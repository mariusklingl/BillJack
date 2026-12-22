// Integration test against a real PostgreSQL (Testcontainers): the GiroCode switch (R-PAY-01) –
// a setting of the letterhead (default on) and one column of an invoice. A draft may change it,
// a finalized invoice may not (R-RE-04), and invoices that existed before the switch keep what
// their stored PDF shows: no code.
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from './client.ts';
import { uuidv7 } from './id.ts';
import { MIGRATIONS_FOLDER, runMigrations } from './migrate.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspace = uuidv7();
const IMMUTABLE = 'BJ001';

interface Journal {
  entries: Array<{ tag: string }>;
}

/** The migrations up to (without) the one whose tag ends in `suffix`, in a folder of their own. */
function migrationsBefore(suffix: string): { folder: string; remove: () => void } {
  const folder = mkdtempSync(path.join(tmpdir(), 'billjack-migrations-'));
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = path.join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as Journal;
  const index = journal.entries.findIndex((entry) => entry.tag.endsWith(suffix));
  if (index < 0) throw new Error(`No migration ending in ${suffix}`);
  journal.entries = journal.entries.slice(0, index);
  writeFileSync(journalPath, JSON.stringify(journal));
  return { folder, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

async function inWorkspace<T>(run: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspace]);
    const result = await run(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

async function insertDraft(client: pg.Client) {
  const id = uuidv7();
  await client.query('insert into invoices (id, workspace_id) values ($1, $2)', [id, workspace]);
  return id;
}

/** A draft of a cancellation of `invoiceId` (R-KOR-01). */
async function insertCorrectionDraft(client: pg.Client, invoiceId: string) {
  const id = uuidv7();
  await client.query(
    `insert into invoices (id, workspace_id, kind, corrects_invoice_id, correction_kind)
     values ($1, $2, 'correction', $3, 'cancellation')`,
    [id, workspace, invoiceId],
  );
  return id;
}

/** A draft with one item, finalized the way the service does it. */
async function insertFinalized(client: pg.Client, number: string): Promise<string> {
  const id = await insertDraft(client);
  const fileId = uuidv7();
  await client.query(
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 1200, 'application/pdf', $4, 'rechnung.pdf')`,
    [fileId, workspace, 'a'.repeat(64), `test/${fileId}`],
  );
  await client.query(
    `insert into invoice_items
       (id, workspace_id, invoice_id, position, name, quantity, unit_price_cents, net_cents, gross_cents)
     values ($1, $2, $3, 1, 'Website-Pflege', 3, 8500, 25500, 25500)`,
    [uuidv7(), workspace, id],
  );
  await client.query(
    `update invoices set
        status = 'open', number = $2, finalized_at = now(), invoice_date = '2027-06-14',
        service_date = '2027-06-10',
        recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
        issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
        header_text_resolved = '', footer_text_resolved = '',
        net_cents = 25500, gross_cents = 25500, open_cents = 25500,
        pdf_file_id = $3, pdf_sha256 = $4, retain_until = '2035-12-31'
      where id = $1`,
    [id, number, fileId, 'a'.repeat(64)],
  );
  return id;
}

const paymentCodeOf = async (id: string): Promise<boolean> => {
  const result = await inWorkspace((c) =>
    c.query<{ payment_code: boolean }>('select payment_code from invoices where id = $1', [id]),
  );
  return result.rows[0]!.payment_code;
};

// Rows written before the switch existed; the full migration runs afterwards.
const before: { draft: string; correction: string; finalized: string } = {
  draft: '',
  correction: '',
  finalized: '',
};

beforeAll(async () => {
  database = await startTestDatabase({ migrate: false });
  const older = migrationsBefore('_payment_code');
  try {
    const handle = createDatabase(database.migratorUrl);
    try {
      await migrate(handle.db, { migrationsFolder: older.folder });
    } finally {
      await handle.close();
    }
  } finally {
    older.remove();
  }
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2)', [
    workspace,
    'Nordlicht Webstudio',
  ]);
  await inWorkspace(async (c) => {
    before.draft = await insertDraft(c);
    before.finalized = await insertFinalized(c, 'RE-1001');
    before.correction = await insertCorrectionDraft(c, before.finalized);
  });
  await runMigrations(database.migratorUrl);
}, 180_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('R-PAY-01: the setting of the workspace', () => {
  it('is on by default', async () => {
    await inWorkspace((c) =>
      c.query('insert into layout_settings (workspace_id) values ($1)', [workspace]),
    );
    const result = await inWorkspace((c) =>
      c.query<{ payment_code: boolean }>(
        'select payment_code from layout_settings where workspace_id = $1',
        [workspace],
      ),
    );
    expect(result.rows[0]!.payment_code).toBe(true);
  });

  it('cannot be NULL', async () => {
    await expect(
      inWorkspace((c) =>
        c.query('update layout_settings set payment_code = null where workspace_id = $1', [
          workspace,
        ]),
      ),
    ).rejects.toMatchObject({ code: '23502' });
  });
});

describe('R-PAY-01: the switch of an invoice', () => {
  it('is off for a row that does not name it, cannot be NULL, and a draft may change it', async () => {
    const id = await inWorkspace((c) => insertDraft(c));
    expect(await paymentCodeOf(id)).toBe(false);
    await inWorkspace((c) =>
      c.query('update invoices set payment_code = true where id = $1', [id]),
    );
    expect(await paymentCodeOf(id)).toBe(true);
    await expect(
      inWorkspace((c) => c.query('update invoices set payment_code = null where id = $1', [id])),
    ).rejects.toMatchObject({ code: '23502' });
  });

  it('R-RE-04: is frozen once the invoice is finalized', async () => {
    const id = await inWorkspace((c) => insertFinalized(c, 'RE-1002'));
    await expect(
      inWorkspace((c) => c.query('update invoices set payment_code = true where id = $1', [id])),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('R-PAY-01: rows from before the switch', () => {
  it('a draft of an invoice takes the default of the setting (on)', async () => {
    expect(await paymentCodeOf(before.draft)).toBe(true);
  });

  it('R-RE-05: a finalized invoice stays without a code', async () => {
    expect(await paymentCodeOf(before.finalized)).toBe(false);
  });

  it('a draft of a correction stays without a code', async () => {
    expect(await paymentCodeOf(before.correction)).toBe(false);
  });
});
