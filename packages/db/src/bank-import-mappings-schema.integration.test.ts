// What the database guarantees for the column mappings of the custom CSV import: a mapping is written
// once and never changed or deleted (a changed mapping is a new row), it belongs to a bank account
// of its own workspace, and an import names only a mapping of its own account – and only a
// `custom_csv` import names one at all.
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
const NO_PRIVILEGE = '42501';
// The published example IBAN of the standard, not an account of anybody.
const EXAMPLE_IBAN = 'DE89370400440532013000';
const SIGNATURE = 'a'.repeat(64);
const MAPPING = JSON.stringify({ version: 1 });
const HEADER = JSON.stringify(['Buchungstag', 'Betrag']);

async function inWorkspace<T>(workspaceId: string, run: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await run(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

async function insertAccount(workspaceId: string, kind: 'bank' | 'cash' = 'bank') {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into payment_accounts (id, workspace_id, name, kind, iban, import_profile)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        workspaceId,
        `Konto ${id.slice(-8)}`,
        kind,
        kind === 'bank' ? EXAMPLE_IBAN : null,
        kind === 'bank' ? 'custom_csv' : null,
      ],
    ),
  );
  return id;
}

async function insertMapping(
  workspaceId: string,
  accountId: string,
  values: { mapping?: string; header?: string; signature?: string } = {},
): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into bank_import_mappings (id, workspace_id, account_id, mapping, header, header_signature)
       values ($1, $2, $3, $4::jsonb, $5::jsonb, $6)`,
      [
        id,
        workspaceId,
        accountId,
        values.mapping ?? MAPPING,
        values.header ?? HEADER,
        values.signature ?? SIGNATURE,
      ],
    ),
  );
  return id;
}

async function insertImport(
  workspaceId: string,
  accountId: string,
  profile: string,
  mappingId: string | null,
): Promise<string> {
  const fileId = uuidv7();
  const id = uuidv7();
  await inWorkspace(workspaceId, async (c) => {
    await c.query(
      `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
       values ($1, $2, $3, 900, 'text/csv', $4, 'umsaetze.csv')`,
      [fileId, workspaceId, 'c'.repeat(64), `test/${fileId}`],
    );
    await c.query(
      `insert into bank_imports
         (id, workspace_id, account_id, file_id, profile, mapping_id, rows_total, rows_new,
          rows_duplicate, rows_invalid, balance_before_cents, balance_after_cents, retain_until)
       values ($1, $2, $3, $4, $5, $6, 0, 0, 0, 0, 0, 0, '2035-12-31')`,
      [id, workspaceId, accountId, fileId, profile, mappingId],
    );
  });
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

describe('bank_import_mappings', () => {
  it('a changed mapping is a new row; the old one stays unchanged', async () => {
    const account = await insertAccount(workspaceA);
    const first = await insertMapping(workspaceA, account);
    await insertMapping(workspaceA, account, { mapping: JSON.stringify({ version: 2 }) });
    const rows = await inWorkspace(workspaceA, (c) =>
      c.query<{ id: string; mapping: unknown }>(
        'select id, mapping from bank_import_mappings where account_id = $1 order by valid_from, id',
        [account],
      ),
    );
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows[0]).toEqual({ id: first, mapping: { version: 1 } });
  });

  it('is never changed or deleted – not by the app, not by the owner', async () => {
    const account = await insertAccount(workspaceA);
    const id = await insertMapping(workspaceA, account);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(`update bank_import_mappings set header_signature = $1 where id = $2`, [
          'b'.repeat(64),
          id,
        ]),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('delete from bank_import_mappings where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      inWorkspace(workspaceA, (c) => c.query('truncate bank_import_mappings cascade')),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });

    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(
        owner.query(`update bank_import_mappings set mapping = '{}'::jsonb where id = $1`, [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(
        owner.query('delete from bank_import_mappings where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(owner.query('truncate bank_import_mappings cascade')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await owner.end();
    }
  });

  it('belongs to a bank account of its own workspace', async () => {
    const foreign = await insertAccount(workspaceB);
    await expect(insertMapping(workspaceA, foreign)).rejects.toMatchObject({ code: IMMUTABLE });
    const cash = await insertAccount(workspaceA, 'cash');
    await expect(insertMapping(workspaceA, cash)).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('checks the shape of mapping, header and signature', async () => {
    const account = await insertAccount(workspaceA);
    for (const values of [
      { mapping: '[]' },
      { mapping: 'null' },
      { header: '{}' },
      { signature: 'not-a-hash' },
    ]) {
      await expect(insertMapping(workspaceA, account, values)).rejects.toMatchObject({
        // A JSON `null` is a value, not SQL NULL: the CHECK refuses it.
        code: CHECK_VIOLATION,
      });
    }
  });

  it('shows a workspace only its own mappings', async () => {
    const account = await insertAccount(workspaceB);
    await insertMapping(workspaceB, account);
    const seen = await inWorkspace(workspaceA, (c) =>
      c.query('select id from bank_import_mappings where account_id = $1', [account]),
    );
    expect(seen.rows).toEqual([]);
  });
});

describe('bank_imports.mapping_id', () => {
  it('a custom_csv import names a mapping of its own account – or none (NULL)', async () => {
    const account = await insertAccount(workspaceA);
    const mapping = await insertMapping(workspaceA, account);
    await expect(insertImport(workspaceA, account, 'custom_csv', mapping)).resolves.toEqual(
      expect.any(String),
    );
    await expect(insertImport(workspaceA, account, 'custom_csv', null)).resolves.toEqual(
      expect.any(String),
    );
  });

  it('refuses a mapping of another account', async () => {
    const account = await insertAccount(workspaceA);
    const other = await insertAccount(workspaceA);
    const mapping = await insertMapping(workspaceA, other);
    await expect(insertImport(workspaceA, account, 'custom_csv', mapping)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });

  it('refuses a mapping on an import of another profile', async () => {
    const account = await insertAccount(workspaceA);
    const mapping = await insertMapping(workspaceA, account);
    for (const profile of ['n26_csv', 'camt053']) {
      await expect(insertImport(workspaceA, account, profile, mapping)).rejects.toMatchObject({
        code: CHECK_VIOLATION,
      });
    }
  });
});
