// What the database guarantees for the coverage confirmations of the coverage check (R-BANK-07):
// "no movements from … to …" is written once and never changed or deleted – taking it back is a row
// of its own that names the confirmation and its stretch; it belongs to a bank account of its own
// workspace. And the two thresholds of the company profile stay inside their bounds.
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
const NOT_NULL_VIOLATION = '23502';
const UNIQUE_VIOLATION = '23505';
const NO_PRIVILEGE = '42501';
// The published example IBAN of the standard, not an account of anybody.
const EXAMPLE_IBAN = 'DE89370400440532013000';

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
        kind === 'bank' ? 'camt053' : null,
      ],
    ),
  );
  return id;
}

interface Row {
  kind?: 'confirmed' | 'withdrawn';
  from?: string;
  to?: string;
  withdraws?: string | null;
}

async function insertRow(workspaceId: string, accountId: string, row: Row = {}): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into bank_coverage_confirmations
         (id, workspace_id, account_id, from_date, to_date, kind, withdraws_id)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [
        id,
        workspaceId,
        accountId,
        row.from ?? '2027-05-03',
        row.to ?? '2027-05-21',
        row.kind ?? 'confirmed',
        row.withdraws ?? null,
      ],
    ),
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

describe('bank_coverage_confirmations', () => {
  it('R-BANK-07: taking a confirmation back is a row of its own; the confirmed row stays', async () => {
    const account = await insertAccount(workspaceA);
    const confirmed = await insertRow(workspaceA, account);
    const withdrawn = await insertRow(workspaceA, account, {
      kind: 'withdrawn',
      withdraws: confirmed,
    });
    const rows = await inWorkspace(workspaceA, (c) =>
      c.query<{ id: string; kind: string; withdraws_id: string | null }>(
        'select id, kind, withdraws_id from bank_coverage_confirmations where account_id = $1 order by id',
        [account],
      ),
    );
    expect(rows.rows).toEqual([
      { id: confirmed, kind: 'confirmed', withdraws_id: null },
      { id: withdrawn, kind: 'withdrawn', withdraws_id: confirmed },
    ]);
  });

  it('R-BANK-07: is never changed or deleted – not by the app, not by the owner', async () => {
    const account = await insertAccount(workspaceA);
    const id = await insertRow(workspaceA, account);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(`update bank_coverage_confirmations set to_date = '2027-06-01' where id = $1`, [
          id,
        ]),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('delete from bank_coverage_confirmations where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      inWorkspace(workspaceA, (c) => c.query('truncate bank_coverage_confirmations cascade')),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });

    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(
        owner.query(`update bank_coverage_confirmations set kind = 'withdrawn' where id = $1`, [
          id,
        ]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(
        owner.query('delete from bank_coverage_confirmations where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(
        owner.query('truncate bank_coverage_confirmations cascade'),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    } finally {
      await owner.end();
    }
  });

  it('belongs to a bank account of its own workspace', async () => {
    const foreign = await insertAccount(workspaceB);
    await expect(insertRow(workspaceA, foreign)).rejects.toMatchObject({ code: IMMUTABLE });
    const cash = await insertAccount(workspaceA, 'cash');
    await expect(insertRow(workspaceA, cash)).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('a confirmation names no other row; a withdrawal names one (with NULL either way)', async () => {
    const account = await insertAccount(workspaceA);
    const confirmed = await insertRow(workspaceA, account);
    await expect(
      insertRow(workspaceA, account, { kind: 'confirmed', withdraws: confirmed }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRow(workspaceA, account, { kind: 'withdrawn', withdraws: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('a withdrawal names a confirmation of the same account and stretch', async () => {
    const account = await insertAccount(workspaceA);
    const other = await insertAccount(workspaceA);
    const confirmed = await insertRow(workspaceA, account);
    await expect(
      insertRow(workspaceA, other, { kind: 'withdrawn', withdraws: confirmed }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertRow(workspaceA, account, { kind: 'withdrawn', withdraws: confirmed, to: '2027-05-20' }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertRow(workspaceA, account, { kind: 'withdrawn', withdraws: uuidv7() }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('a withdrawal cannot name a withdrawal, and a confirmation is taken back once', async () => {
    const account = await insertAccount(workspaceA);
    const confirmed = await insertRow(workspaceA, account);
    const withdrawn = await insertRow(workspaceA, account, {
      kind: 'withdrawn',
      withdraws: confirmed,
    });
    await expect(
      insertRow(workspaceA, account, { kind: 'withdrawn', withdraws: withdrawn }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertRow(workspaceA, account, { kind: 'withdrawn', withdraws: confirmed }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('checks the stretch: start not after end, at most 366 days', async () => {
    const account = await insertAccount(workspaceA);
    await expect(
      insertRow(workspaceA, account, { from: '2027-05-21', to: '2027-05-20' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRow(workspaceA, account, { from: '2027-01-01', to: '2028-01-02' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRow(workspaceA, account, { from: '2028-01-01', to: '2028-12-31' }),
    ).resolves.toEqual(expect.any(String));
    await expect(
      insertRow(workspaceA, account, { from: '2027-05-03', to: '2027-05-03' }),
    ).resolves.toEqual(expect.any(String));
  });

  it('shows a workspace only its own confirmations', async () => {
    const account = await insertAccount(workspaceB);
    await insertRow(workspaceB, account);
    const seen = await inWorkspace(workspaceA, (c) =>
      c.query('select id from bank_coverage_confirmations where account_id = $1', [account]),
    );
    expect(seen.rows).toEqual([]);
  });
});

describe('company_profile thresholds of the coverage', () => {
  async function profile(): Promise<void> {
    await inWorkspace(workspaceA, (c) =>
      c.query('insert into company_profile (workspace_id) values ($1) on conflict do nothing', [
        workspaceA,
      ]),
    );
  }

  it('R-BANK-07: start at 10 and 14 days', async () => {
    await profile();
    const { rows } = await inWorkspace(workspaceA, (c) =>
      c.query<{ coverage_gap_days: number; stale_import_days: number }>(
        'select coverage_gap_days, stale_import_days from company_profile where workspace_id = $1',
        [workspaceA],
      ),
    );
    expect(rows[0]).toEqual({ coverage_gap_days: 10, stale_import_days: 14 });
  });

  it.each([
    ['coverage_gap_days', 1],
    ['coverage_gap_days', 90],
    ['stale_import_days', 1],
    ['stale_import_days', 180],
  ])('R-BANK-07: accepts %s = %i', async (column, value) => {
    await profile();
    await inWorkspace(workspaceA, (c) =>
      c.query(`update company_profile set ${column} = $2 where workspace_id = $1`, [
        workspaceA,
        value,
      ]),
    );
  });

  it.each([
    ['coverage_gap_days', 0, 'company_profile_coverage_gap_days_check'],
    ['coverage_gap_days', 91, 'company_profile_coverage_gap_days_check'],
    ['stale_import_days', 0, 'company_profile_stale_import_days_check'],
    ['stale_import_days', 181, 'company_profile_stale_import_days_check'],
  ])('R-BANK-07: refuses %s = %i', async (column, value, constraint) => {
    await profile();
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(`update company_profile set ${column} = $2 where workspace_id = $1`, [
          workspaceA,
          value,
        ]),
      ),
    ).rejects.toMatchObject({ constraint });
  });

  it.each(['coverage_gap_days', 'stale_import_days'])(
    'R-BANK-07: refuses NULL in %s',
    async (column) => {
      await profile();
      await expect(
        inWorkspace(workspaceA, (c) =>
          c.query(`update company_profile set ${column} = null where workspace_id = $1`, [
            workspaceA,
          ]),
        ),
      ).rejects.toMatchObject({ code: NOT_NULL_VIOLATION });
    },
  );
});
