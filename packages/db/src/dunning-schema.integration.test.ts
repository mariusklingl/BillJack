// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for dunning letters – written once, never changed or deleted,
// only the first sending marked; only a finalized invoice of the same workspace; the amounts add
// up; levels are settings and may change.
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
     values ($1, $2, $3, 1200, 'application/pdf', $4, 'mahnung.pdf')`,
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

async function insertNotice(
  workspaceId: string,
  invoiceId: string,
  overrides: { open?: number; fee?: number; total?: number; deadline?: string } = {},
): Promise<string> {
  const id = uuidv7();
  const fileId = await insertFile(workspaceId);
  const open = overrides.open ?? 25_500;
  const fee = overrides.fee ?? 500;
  await run(
    workspaceId,
    `insert into dunning_notices
       (id, workspace_id, invoice_id, level, level_name, notice_date, invoice_number, due_date,
        payment_deadline, open_cents, fee_cents, interest_cents, total_cents, subject, letter_text,
        mail_body, issuer, recipient, pdf_file_id, pdf_sha256)
     values ($1, $2, $3, 1, 'Zahlungserinnerung', '2027-03-05', 'RE-1001', '2027-01-19', $4,
       $5, $6, 0, $7, 'Zahlungserinnerung', 'Guten Tag', 'Guten Tag',
       '{"name":"Nordlicht Webstudio"}'::jsonb, '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb, $8, $9)`,
    [
      id,
      workspaceId,
      invoiceId,
      overrides.deadline ?? '2027-03-12',
      open,
      fee,
      overrides.total ?? open + fee,
      fileId,
      'c'.repeat(64),
    ],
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

describe('dunning letters', () => {
  it('are written for a finalized invoice and never changed or deleted', async () => {
    const invoice = await insertInvoice(workspaceA);
    const id = await insertNotice(workspaceA, invoice);
    for (const sql of [
      'update dunning_notices set fee_cents = 0, total_cents = open_cents where id = $1',
      "update dunning_notices set letter_text = 'anders' where id = $1",
      "update dunning_notices set payment_deadline = '2027-04-01' where id = $1",
      'delete from dunning_notices where id = $1',
    ]) {
      await expect(run(workspaceA, sql, [id])).rejects.toMatchObject({ code: IMMUTABLE });
    }
    await expect(run(workspaceA, 'truncate dunning_notices')).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|42501)$/) as unknown,
    });
  });

  it('marks the first sending once', async () => {
    const id = await insertNotice(workspaceA, await insertInvoice(workspaceA));
    await run(workspaceA, 'update dunning_notices set sent_at = now() where id = $1', [id]);
    await expect(
      run(
        workspaceA,
        "update dunning_notices set sent_at = now() + interval '1 day' where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('only for a finalized invoice of the same workspace', async () => {
    const draft = await insertInvoice(workspaceA, false);
    await expect(insertNotice(workspaceA, draft)).rejects.toMatchObject({ code: IMMUTABLE });
    const foreign = await insertInvoice(workspaceB);
    await expect(insertNotice(workspaceA, foreign)).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|23503)$/) as unknown,
    });
  });

  it('adds open, fee and interest up; the deadline is not before the letter', async () => {
    const invoice = await insertInvoice(workspaceA);
    await expect(insertNotice(workspaceA, invoice, { total: 1 })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertNotice(workspaceA, invoice, { open: 0, total: 500 })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(
      insertNotice(workspaceA, invoice, { deadline: '2027-03-04' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('another workspace sees none', async () => {
    await insertNotice(workspaceA, await insertInvoice(workspaceA));
    const seen = await run(workspaceB, 'select id from dunning_notices');
    expect(seen.rowCount).toBe(0);
  });
});

describe('dunning levels', () => {
  it('are settings: replaced freely, one row per level', async () => {
    const insert = (level: number, days: number) =>
      run(
        workspaceA,
        `insert into dunning_levels
           (id, workspace_id, level, name, days_after_due, subject, letter_text, mail_body)
         values ($4, $1, $2, 'Erinnerung', $3, 'Betreff', 'Text', 'Mail')`,
        [workspaceA, level, days, uuidv7()],
      );
    await insert(1, 7);
    await expect(insert(1, 10)).rejects.toMatchObject({ code: '23505' });
    await expect(insert(6, 10)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(workspaceA, 'update dunning_levels set days_after_due = 10 where level = 1');
    await run(workspaceA, 'delete from dunning_levels');
  });
});
