// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for payment accounts, imports and transactions – imported lines stay as they are
// (R-BANK-05), a line exists once per account (R-BANK-03), workspaces never mix.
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

async function insertAccount(
  workspaceId: string,
  kind: 'bank' | 'cash' = 'bank',
  name = `Geschäftskonto ${uuidv7().slice(-6)}`,
): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into payment_accounts (id, workspace_id, name, kind, iban, import_profile)
       values ($1, $2, $3, $4, $5, $6)`,
      [
        id,
        workspaceId,
        name,
        kind,
        kind === 'bank' ? EXAMPLE_IBAN : null,
        kind === 'bank' ? 'n26_csv' : null,
      ],
    ),
  );
  return id;
}

async function insertImport(workspaceId: string, accountId: string): Promise<string> {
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
         (id, workspace_id, account_id, file_id, profile, rows_total, rows_new, rows_duplicate,
          rows_invalid, balance_before_cents, balance_after_cents, retain_until)
       values ($1, $2, $3, $4, 'n26_csv', 3, 2, 1, 0, 0, 1000, '2035-12-31')`,
      [id, workspaceId, accountId, fileId],
    );
  });
  return id;
}

interface Line {
  amountCents?: number;
  openCents?: number;
  state?: string;
  fingerprint?: string;
  seq?: number;
}

const insertImported = (
  client: pg.Client,
  workspaceId: string,
  accountId: string,
  importId: string,
  line: Line = {},
) => {
  const amount = line.amountCents ?? -1071_0;
  return client.query<{ id: string }>(
    `insert into transactions
       (id, workspace_id, account_id, import_id, booking_date, counterparty_name, type, reference,
        amount_cents, open_cents, state, fingerprint, fingerprint_seq, raw)
     values ($1, $2, $3, $4, '2027-06-10', 'Cloudhost AG', 'direct_debit', 'Rechnung 88213',
             $5, $6, $7, $8, $9, '{"Partner Name":"Cloudhost AG"}'::jsonb)
     returning id`,
    [
      uuidv7(),
      workspaceId,
      accountId,
      importId,
      amount,
      line.openCents ?? Math.abs(amount),
      line.state ?? 'open',
      line.fingerprint ?? 'f'.repeat(64),
      line.seq ?? 1,
    ],
  );
};

const insertManual = (client: pg.Client, workspaceId: string, accountId: string, amount = -880) =>
  client.query<{ id: string }>(
    `insert into transactions
       (id, workspace_id, account_id, booking_date, counterparty_name, type, amount_cents, open_cents)
     values ($1, $2, $3, '2027-06-03', 'Copyshop Wik', 'cash', $4, $5)
     returning id`,
    [uuidv7(), workspaceId, accountId, amount, Math.abs(amount)],
  );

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

describe('payment accounts', () => {
  it('keep name and built-in account unique per workspace', async () => {
    await insertAccount(workspaceA, 'bank', 'Geschäftskonto');
    await expect(insertAccount(workspaceA, 'bank', 'geschäftskonto')).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await expect(insertAccount(workspaceB, 'bank', 'Geschäftskonto')).resolves.toBeTypeOf('string');

    const builtIn = (workspaceId: string) =>
      inWorkspace(workspaceId, (c) =>
        c.query(
          `insert into payment_accounts (id, workspace_id, name, kind, system_key)
           values ($1, $2, $3, 'cash', 'cash')`,
          [uuidv7(), workspaceId, `Barkasse ${uuidv7().slice(-6)}`],
        ),
      );
    await builtIn(workspaceA);
    await expect(builtIn(workspaceA)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('give IBAN and import profile to bank accounts only', async () => {
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into payment_accounts (id, workspace_id, name, kind, iban)
           values ($1, $2, 'Kasse mit IBAN', 'cash', $3)`,
          [uuidv7(), workspaceA, EXAMPLE_IBAN],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into payment_accounts (id, workspace_id, name, kind, iban)
           values ($1, $2, 'Konto mit Leerzeichen', 'bank', 'DE89 3704 0044 0532 0130 00')`,
          [uuidv7(), workspaceA],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('are archived, never deleted, and keep their kind', async () => {
    const id = await insertAccount(workspaceA);
    await inWorkspace(workspaceA, (c) =>
      c.query(
        "update payment_accounts set archived_at = now(), name = 'Altes Konto' where id = $1",
        [id],
      ),
    );
    await expect(
      inWorkspace(workspaceA, (c) => c.query('delete from payment_accounts where id = $1', [id])),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          "update payment_accounts set kind = 'cash', iban = null, import_profile = null where id = $1",
          [id],
        ),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('lock the IBAN once the account has transactions', async () => {
    const id = await insertAccount(workspaceA);
    await inWorkspace(workspaceA, (c) =>
      c.query("update payment_accounts set iban = 'GB82WEST12345698765432' where id = $1", [id]),
    );
    await inWorkspace(workspaceA, (c) => insertManual(c, workspaceA, id));
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update payment_accounts set iban = $2 where id = $1', [id, EXAMPLE_IBAN]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('imports', () => {
  it('R-BANK-05: are append-only', async () => {
    const account = await insertAccount(workspaceA);
    const id = await insertImport(workspaceA, account);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update bank_imports set rows_new = 9 where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      inWorkspace(workspaceA, (c) => c.query('delete from bank_imports where id = $1', [id])),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });

    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(
        owner.query('update bank_imports set rows_new = 9 where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(owner.query('truncate bank_imports cascade')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await owner.end();
    }
  });

  it('R-BANK-07: name the periods of their statements as a list', async () => {
    const account = await insertAccount(workspaceA);
    const importId = await insertImport(workspaceA, account);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `update bank_imports set statement_periods = '[{"from":"2027-01-01","to":"2027-01-31"}]'::jsonb
           where id = $1`,
          [importId],
        ),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    const fileId = uuidv7();
    const insert = (periods: string) =>
      inWorkspace(workspaceA, async (c) => {
        await c.query(
          `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
           values ($1, $2, $3, 900, 'application/xml', $4, 'auszug.xml')
           on conflict do nothing`,
          [fileId, workspaceA, 'd'.repeat(64), `test/${fileId}`],
        );
        await c.query(
          `insert into bank_imports
             (id, workspace_id, account_id, file_id, profile, rows_total, rows_new, rows_duplicate,
              rows_invalid, balance_before_cents, balance_after_cents, retain_until, statement_periods)
           values ($1, $2, $3, $4, 'camt053', 0, 0, 0, 0, 0, 0, '2035-12-31', $5::jsonb)`,
          [uuidv7(), workspaceA, account, fileId, periods],
        );
      });
    await expect(insert('{"from":"2027-01-01"}')).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(
      insert('[{"from":"2027-01-01","to":"2027-01-31"},{"from":"2027-03-01","to":"2027-03-31"}]'),
    ).resolves.toBeUndefined();
  });

  it('belong to a bank account of their own workspace, and their counts add up', async () => {
    const foreign = await insertAccount(workspaceB);
    await expect(insertImport(workspaceA, foreign)).rejects.toMatchObject({ code: IMMUTABLE });
    const cash = await insertAccount(workspaceA, 'cash');
    await expect(insertImport(workspaceA, cash)).rejects.toMatchObject({ code: IMMUTABLE });

    const account = await insertAccount(workspaceA);
    const fileId = uuidv7();
    await expect(
      inWorkspace(workspaceA, async (c) => {
        await c.query(
          `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
           values ($1, $2, $3, 900, 'text/csv', $4, 'umsaetze.csv')`,
          [fileId, workspaceA, 'd'.repeat(64), `test/${fileId}`],
        );
        await c.query(
          `insert into bank_imports
             (id, workspace_id, account_id, file_id, profile, rows_total, rows_new, rows_duplicate,
              rows_invalid, balance_before_cents, balance_after_cents, retain_until)
           values ($1, $2, $3, $4, 'n26_csv', 10, 2, 1, 0, 0, 0, '2035-12-31')`,
          [uuidv7(), workspaceA, account, fileId],
        );
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('transactions', () => {
  it('R-BANK-05: let only open amount, state and note change', async () => {
    const account = await insertAccount(workspaceA);
    const importId = await insertImport(workspaceA, account);
    const { rows } = await inWorkspace(workspaceA, (c) =>
      insertImported(c, workspaceA, account, importId),
    );
    const id = rows[0]?.id;

    await inWorkspace(workspaceA, async (c) => {
      await c.query("update transactions set state = 'partial', open_cents = 5000 where id = $1", [
        id,
      ]);
      await c.query("update transactions set state = 'allocated', open_cents = 0 where id = $1", [
        id,
      ]);
      await c.query("update transactions set note = 'Hosting Juni' where id = $1", [id]);
    });

    for (const change of [
      'amount_cents = -1',
      "booking_date = '2027-01-01'",
      "counterparty_name = 'Jemand anders'",
      "reference = 'Anders'",
      "counterparty_iban = 'DE89370400440532013000'",
      "type = 'transfer'",
      `raw = '{"Partner Name":"X"}'::jsonb`,
      "fingerprint = repeat('a', 64)",
      'import_id = null, fingerprint = null, fingerprint_seq = null, raw = null',
      "search_text = 'x'",
    ]) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          c.query(`update transactions set ${change} where id = $1`, [id]),
        ),
        change,
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('R-EUR-05: an ignored line carries a reason, and only an ignored one', async () => {
    const account = await insertAccount(workspaceA);
    const importId = await insertImport(workspaceA, account);
    const { rows } = await inWorkspace(workspaceA, (c) =>
      insertImported(c, workspaceA, account, importId, { fingerprint: '4'.repeat(64) }),
    );
    const id = rows[0]?.id;
    for (const change of [
      "state = 'ignored'",
      "ignore_reason = 'own_transfer'",
      "state = 'ignored', ignore_reason = 'other'",
      "state = 'ignored', ignore_reason = 'guessed'",
      "state = 'ignored', ignore_note = 'ohne Grund'",
    ]) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          c.query(`update transactions set ${change} where id = $1`, [id]),
        ),
        change,
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
    await inWorkspace(workspaceA, async (c) => {
      await c.query(
        "update transactions set state = 'ignored', ignore_reason = 'other', ignore_note = 'Testbuchung der Bank' where id = $1",
        [id],
      );
      await c.query(
        "update transactions set state = 'open', ignore_reason = null, ignore_note = null where id = $1",
        [id],
      );
      await c.query(
        "update transactions set state = 'ignored', ignore_reason = 'own_transfer' where id = $1",
        [id],
      );
    });
  });

  it('R-BANK-05: cannot be deleted – imported or entered by hand', async () => {
    const account = await insertAccount(workspaceA, 'cash');
    const { rows } = await inWorkspace(workspaceA, (c) => insertManual(c, workspaceA, account));
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('delete from transactions where id = $1', [rows[0]?.id]),
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });

    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(
        owner.query('delete from transactions where id = $1', [rows[0]?.id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      // `cascade`: receipts point at transactions, and the guard must answer, not the foreign key.
      await expect(owner.query('truncate transactions cascade')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await owner.end();
    }
  });

  it('R-BANK-02, R-BANK-03: exist once per account, fingerprint and sequence', async () => {
    const account = await insertAccount(workspaceA);
    const other = await insertAccount(workspaceA);
    const importId = await insertImport(workspaceA, account);
    const otherImport = await insertImport(workspaceA, other);
    const fingerprint = 'e'.repeat(64);

    await inWorkspace(workspaceA, async (c) => {
      await insertImported(c, workspaceA, account, importId, { fingerprint, seq: 1 });
      // the same line twice in one file: sequence 2
      await insertImported(c, workspaceA, account, importId, { fingerprint, seq: 2 });
      // the same line on another account is another transaction
      await insertImported(c, workspaceA, other, otherImport, { fingerprint, seq: 1 });
    });
    await expect(
      inWorkspace(workspaceA, (c) =>
        insertImported(c, workspaceA, account, importId, { fingerprint, seq: 2 }),
      ),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    // manual entries carry no fingerprint and never collide
    await inWorkspace(workspaceA, async (c) => {
      await insertManual(c, workspaceA, account);
      await insertManual(c, workspaceA, account);
    });
  });

  it('keep the open amount in step with the state, and never amount to 0', async () => {
    const account = await insertAccount(workspaceA);
    const importId = await insertImport(workspaceA, account);
    const bad: Line[] = [
      { amountCents: 0, openCents: 0 },
      { amountCents: -1000, openCents: 999, state: 'open' },
      { amountCents: -1000, openCents: 1000, state: 'allocated' },
      { amountCents: -1000, openCents: 0, state: 'partial' },
      { amountCents: -1000, openCents: 1001, state: 'partial' },
      { amountCents: -1000, openCents: 500, state: 'ignored' },
      { amountCents: 1000, openCents: -1000, state: 'open' },
    ];
    for (const [index, line] of bad.entries()) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          insertImported(c, workspaceA, account, importId, {
            ...line,
            fingerprint: String(index).repeat(64).slice(0, 64),
          }),
        ),
        JSON.stringify(line),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('carry fingerprint and raw line exactly when they were imported', async () => {
    const account = await insertAccount(workspaceA);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into transactions
             (id, workspace_id, account_id, booking_date, type, amount_cents, open_cents, fingerprint, fingerprint_seq)
           values ($1, $2, $3, '2027-06-03', 'cash', -100, 100, $4, 1)`,
          [uuidv7(), workspaceA, account, 'a'.repeat(64)],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('a missing value never slips through a check: no import without fingerprint, no amount without currency', async () => {
    const account = await insertAccount(workspaceA);
    const importId = await insertImport(workspaceA, account);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into transactions
             (id, workspace_id, account_id, import_id, booking_date, type, amount_cents, open_cents, raw)
           values ($1, $2, $3, $4, '2027-06-03', 'transfer', -100, 100, '{}'::jsonb)`,
          [uuidv7(), workspaceA, account, importId],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into transactions
             (id, workspace_id, account_id, booking_date, type, amount_cents, open_cents, original_currency)
           values ($1, $2, $3, '2027-06-03', 'cash', -100, 100, 'USD')`,
          [uuidv7(), workspaceA, account],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('workspace isolation', () => {
  it('shows a workspace only its own accounts, imports and transactions', async () => {
    const account = await insertAccount(workspaceB);
    const importId = await insertImport(workspaceB, account);
    await inWorkspace(workspaceB, (c) =>
      insertImported(c, workspaceB, account, importId, { fingerprint: '9'.repeat(64) }),
    );
    for (const [table, column, value] of [
      ['payment_accounts', 'id', account],
      ['bank_imports', 'id', importId],
      ['transactions', 'account_id', account],
    ] as const) {
      const seen = await inWorkspace(workspaceA, (c) =>
        c.query(`select 1 from ${table} where ${column} = $1`, [value]),
      );
      expect(seen.rowCount, table).toBe(0);
    }
  });

  it('refuses a transaction on an account or import of another workspace', async () => {
    const foreignAccount = await insertAccount(workspaceB);
    await expect(
      inWorkspace(workspaceA, (c) => insertManual(c, workspaceA, foreignAccount)),
    ).rejects.toMatchObject({ code: IMMUTABLE });

    const account = await insertAccount(workspaceA);
    const other = await insertAccount(workspaceA);
    const otherImport = await insertImport(workspaceA, other);
    await expect(
      inWorkspace(workspaceA, (c) =>
        insertImported(c, workspaceA, account, otherImport, { fingerprint: '8'.repeat(64) }),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});
