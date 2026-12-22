// The import profiles the database accepts since the CAMT import: `camt053`
// and – for the custom CSV import – `custom_csv`, on accounts and on imports; nothing else, and a
// profile only on a bank account.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;
const workspaceId = uuidv7();
const CHECK_VIOLATION = '23514';
// The published example IBAN of the standard, not an account of anybody.
const EXAMPLE_IBAN = 'DE89370400440532013000';

async function inWorkspace<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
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

const insertAccount = (kind: 'bank' | 'cash', profile: string | null): Promise<string> => {
  const id = uuidv7();
  return inWorkspace(async (client) => {
    await client.query(
      `insert into payment_accounts (id, workspace_id, name, kind, iban, import_profile)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        workspaceId,
        `Konto ${id.slice(-8)}`,
        kind,
        kind === 'bank' ? EXAMPLE_IBAN : null,
        profile,
      ],
    );
    return id;
  });
};

const insertImport = (accountId: string, profile: string | null): Promise<void> =>
  inWorkspace(async (client) => {
    const fileId = uuidv7();
    await client.query(
      `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
       values ($1, $2, $3, 900, 'application/xml', $4, 'auszug.xml')`,
      [fileId, workspaceId, 'd'.repeat(64), `test/${fileId}`],
    );
    await client.query(
      `insert into bank_imports
         (id, workspace_id, account_id, file_id, profile, rows_total, rows_new, rows_duplicate,
          rows_invalid, balance_before_cents, balance_after_cents, retain_until)
       values ($1, $2, $3, $4, $5, 0, 0, 0, 0, 0, 0, '2035-12-31')`,
      [uuidv7(), workspaceId, accountId, fileId, profile],
    );
  });

const sqlState = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2)', [
    workspaceId,
    'Nordlicht Webstudio',
  ]);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('payment_accounts_import_profile_check', () => {
  it.each(['n26_csv', 'camt053', 'custom_csv'])('accepts %s on a bank account', async (profile) => {
    await expect(insertAccount('bank', profile)).resolves.toEqual(expect.any(String));
  });

  it('accepts a bank account without profile and a cash box without one (NULL)', async () => {
    await expect(insertAccount('bank', null)).resolves.toEqual(expect.any(String));
    await expect(insertAccount('cash', null)).resolves.toEqual(expect.any(String));
  });

  it.each([
    ['an unknown profile', 'bank', 'mt940'],
    ['a profile on a cash box', 'cash', 'camt053'],
  ] as const)('refuses %s', async (_case, kind, profile) => {
    const error: unknown = await insertAccount(kind, profile).catch((caught: unknown) => caught);
    expect(sqlState(error)).toBe(CHECK_VIOLATION);
  });
});

describe('bank_imports_profile_check', () => {
  it.each(['n26_csv', 'camt053', 'custom_csv'])('accepts an import with %s', async (profile) => {
    const account = await insertAccount('bank', 'camt053');
    await expect(insertImport(account, profile)).resolves.toBeUndefined();
  });

  it.each([['an unknown profile', 'camt052'] as const, ['no profile (NULL)', null] as const])(
    'refuses %s',
    async (_case, profile) => {
      const account = await insertAccount('bank', 'camt053');
      const error: unknown = await insertImport(account, profile).catch(
        (caught: unknown) => caught,
      );
      // NULL is refused by NOT NULL (23502), every other value by the CHECK.
      expect(sqlState(error)).toBe(profile === null ? '23502' : CHECK_VIOLATION);
    },
  );
});
