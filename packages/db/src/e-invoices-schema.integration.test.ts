// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the e-invoice of an invoice (INV-20) – written once, never
// changed or deleted; only for a finalized invoice and a file of the same workspace; one per
// invoice and format.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';

async function inWorkspace<T>(workspaceId: string, fn: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await fn(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query(sql, values));

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 1200, 'application/xml', $4, 'RE-1001.xml')`,
    [id, workspaceId, 'c'.repeat(64), `test/${id}`],
  );
  return id;
}

async function insertInvoice(workspaceId: string, finalized = true): Promise<string> {
  const id = uuidv7();
  await run(workspaceId, 'insert into invoices (id, workspace_id) values ($1, $2)', [
    id,
    workspaceId,
  ]);
  if (!finalized) return id;
  const fileId = await insertFile(workspaceId);
  await run(
    workspaceId,
    `update invoices set status = 'open', number = $2, finalized_at = now(),
       invoice_date = '2027-01-05', service_date = '2027-01-05',
       recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
       issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
       header_text_resolved = '', footer_text_resolved = '', pdf_file_id = $3,
       pdf_sha256 = $4, retain_until = '2035-12-31'
     where id = $1`,
    [id, `RE-${uuidv7().slice(-6)}`, fileId, 'b'.repeat(64)],
  );
  return id;
}

async function insertEInvoice(
  workspaceId: string,
  invoiceId: string,
  fileId?: string,
): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into invoice_e_invoices
       (id, workspace_id, invoice_id, format, format_version, file_id, sha256)
     values ($1, $2, $3, 'xrechnung_cii', '3.0', $4, $5)`,
    [id, workspaceId, invoiceId, fileId ?? (await insertFile(workspaceId)), 'd'.repeat(64)],
  );
  return id;
}

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2), ($3, $4)', [
    workspaceA,
    'Nordlicht Webstudio',
    workspaceB,
    'Petersen Ferienwohnung',
  ]);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('e-invoices', () => {
  it('are written once for a finalized invoice and never changed or deleted', async () => {
    const id = await insertEInvoice(workspaceA, await insertInvoice(workspaceA));
    for (const sql of [
      "update invoice_e_invoices set sha256 = repeat('e', 64) where id = $1",
      "update invoice_e_invoices set format_version = '3.1' where id = $1",
      'delete from invoice_e_invoices where id = $1',
    ]) {
      await expect(run(workspaceA, sql, [id])).rejects.toMatchObject({ code: IMMUTABLE });
    }
    await expect(run(workspaceA, 'truncate invoice_e_invoices')).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|42501)$/) as unknown,
    });
  });

  it('one per invoice and format', async () => {
    const invoice = await insertInvoice(workspaceA);
    await insertEInvoice(workspaceA, invoice);
    await expect(insertEInvoice(workspaceA, invoice)).rejects.toMatchObject({ code: '23505' });
  });

  it('only for a finalized invoice and a file of the same workspace', async () => {
    const draft = await insertInvoice(workspaceA, false);
    await expect(insertEInvoice(workspaceA, draft)).rejects.toMatchObject({ code: IMMUTABLE });
    const foreign = await insertInvoice(workspaceB);
    await expect(insertEInvoice(workspaceA, foreign)).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|23503)$/) as unknown,
    });
    const foreignFile = await insertFile(workspaceB);
    await expect(
      insertEInvoice(workspaceA, await insertInvoice(workspaceA), foreignFile),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|23503)$/) as unknown });
  });

  it('only the known format; another workspace sees none', async () => {
    const invoice = await insertInvoice(workspaceA);
    await expect(
      run(
        workspaceA,
        `insert into invoice_e_invoices
           (id, workspace_id, invoice_id, format, format_version, file_id, sha256)
         values ($1, $2, $3, 'zugferd', '2.3', $4, $5)`,
        [uuidv7(), workspaceA, invoice, await insertFile(workspaceA), 'd'.repeat(64)],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const seen = await run(workspaceB, 'select id from invoice_e_invoices');
    expect(seen.rowCount).toBe(0);
  });
});
