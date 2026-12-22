// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for receipts – a draft is free, a finalized receipt and its items are locked
// (R-BEL-03, R-GOBD-01), its items add up (R-BEL-01), and one workspace never reaches another
// one's receipts.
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
const HASH = 'b'.repeat(64);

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

const refused = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query(sql, values));

async function insertCategory(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into categories (id, workspace_id, name, group_key, direction, euer_position)
       values ($1, $2, $3, 'office', 'expense', 'euer.ba.buero')`,
      [id, workspaceId, `Bürobedarf ${id.slice(-6)}`],
    ),
  );
  return id;
}

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
       values ($1, $2, $3, 1200, 'application/pdf', $4, 'beleg.pdf')`,
      [id, workspaceId, HASH, `test/${id}`],
    ),
  );
  return id;
}

async function insertDraft(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into receipts (id, workspace_id, counterparty_name, receipt_date)
       values ($1, $2, 'Papierhaus Nord', '2027-03-04')`,
      [id, workspaceId],
    ),
  );
  return id;
}

const insertItem = (
  client: pg.Client,
  workspaceId: string,
  receiptId: string,
  position: number,
  categoryId: string | null,
  amountCents: number | null,
) =>
  client.query(
    `insert into receipt_items (id, workspace_id, receipt_id, position, category_id, amount_cents)
     values ($1, $2, $3, $4, $5, $6)`,
    [uuidv7(), workspaceId, receiptId, position, categoryId, amountCents],
  );

const FINALIZE = `update receipts set
    status = 'open', finalized_at = now(), gross_cents = $2, open_cents = $2,
    file_id = $3, file_sha256 = $4, retain_until = '2035-12-31'
  where id = $1`;

/** A draft with two items (23,80 € and 11,20 €), finalized the way the service does it. */
async function insertFinalized(workspaceId: string, categoryId: string): Promise<string> {
  const id = await insertDraft(workspaceId);
  const fileId = await insertFile(workspaceId);
  await inWorkspace(workspaceId, async (c) => {
    await insertItem(c, workspaceId, id, 1, categoryId, 2380);
    await insertItem(c, workspaceId, id, 2, categoryId, 1120);
    await c.query(FINALIZE, [id, 3500, fileId, HASH]);
  });
  return id;
}

let categoryA: string;
let categoryB: string;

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
  categoryA = await insertCategory(workspaceA);
  categoryB = await insertCategory(workspaceB);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('a draft', () => {
  it('can be changed and deleted, with its items – also half filled', async () => {
    const id = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, async (c) => {
      await insertItem(c, workspaceA, id, 1, null, null);
      await c.query('update receipt_items set amount_cents = 990 where receipt_id = $1', [id]);
      await c.query("update receipts set number = 'R-118', revision = revision + 1 where id = $1", [
        id,
      ]);
      await c.query('delete from receipt_items where receipt_id = $1', [id]);
      await c.query('delete from receipts where id = $1', [id]);
    });
    const left = await inWorkspace(workspaceA, (c) =>
      c.query('select 1 from receipts where id = $1', [id]),
    );
    expect(left.rowCount).toBe(0);
  });

  it('counts nowhere: no open amount, no retention date, no cancellation', async () => {
    const id = await insertDraft(workspaceA);
    for (const change of [
      'open_cents = 100, gross_cents = 100',
      "retain_until = '2035-12-31'",
      "cancelled_at = now(), cancel_reason = 'x'",
      "rc_base_cents = 100, reverse_charge = 'eu'",
    ]) {
      await expect(
        refused(workspaceA, `update receipts set ${change} where id = $1`, [id]),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('cannot be created finalized', async () => {
    await expect(
      refused(
        workspaceA,
        `insert into receipts (id, workspace_id, status, finalized_at, counterparty_name,
           receipt_date, gross_cents, open_cents, self_made_occasion, self_made_reason, retain_until)
         values ($1, $2, 'open', now(), 'Copyshop Wik', '2027-03-04', 500, 500, 'Kopien',
           'Kassenzettel verloren', '2035-12-31')`,
        [uuidv7(), workspaceA],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('finalizing', () => {
  it('R-BEL-01: needs items, every item with category and amount, and their sum as total', async () => {
    const fileId = await insertFile(workspaceA);

    const empty = await insertDraft(workspaceA);
    await expect(refused(workspaceA, FINALIZE, [empty, 3500, fileId, HASH])).rejects.toMatchObject({
      code: IMMUTABLE,
    });

    const halfFilled = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, async (c) => {
      await insertItem(c, workspaceA, halfFilled, 1, categoryA, 3500);
      await insertItem(c, workspaceA, halfFilled, 2, null, null);
    });
    await expect(
      refused(workspaceA, FINALIZE, [halfFilled, 3500, fileId, HASH]),
    ).rejects.toMatchObject({ code: IMMUTABLE });

    const wrongSum = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, wrongSum, 1, categoryA, 3400));
    await expect(
      refused(workspaceA, FINALIZE, [wrongSum, 3500, fileId, HASH]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      refused(workspaceA, FINALIZE, [wrongSum, 3400, fileId, HASH]),
    ).resolves.toBeTruthy();
  });

  it('R-BEL-02/R-GOBD-09: needs the original file – or the texts of an own receipt', async () => {
    const id = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 1, categoryA, 500));
    const withoutFile = `update receipts set status = 'open', finalized_at = now(),
      gross_cents = 500, open_cents = 500, retain_until = '2035-12-31' where id = $1`;
    await expect(refused(workspaceA, withoutFile, [id])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await refused(
      workspaceA,
      "update receipts set self_made_occasion = 'Kopien', self_made_reason = 'Kassenzettel verloren' where id = $1",
      [id],
    );
    await expect(refused(workspaceA, withoutFile, [id])).resolves.toBeTruthy();
  });

  it('R-BEL-06: cash and private payments carry the day of payment, bank payments do not', async () => {
    const fileId = await insertFile(workspaceA);
    const id = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 1, categoryA, 500));
    await refused(workspaceA, "update receipts set payment_method = 'cash' where id = $1", [id]);
    await expect(refused(workspaceA, FINALIZE, [id, 500, fileId, HASH])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await refused(workspaceA, "update receipts set paid_on = '2027-03-04' where id = $1", [id]);
    await expect(refused(workspaceA, FINALIZE, [id, 500, fileId, HASH])).resolves.toBeTruthy();
  });

  it('R-KU-09: § 13b needs base, tax and quarter – and is never set on income', async () => {
    const fileId = await insertFile(workspaceA);
    const id = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 1, categoryA, 2000));
    await refused(
      workspaceA,
      "update receipts set reverse_charge = 'third_country' where id = $1",
      [id],
    );
    await expect(refused(workspaceA, FINALIZE, [id, 2000, fileId, HASH])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    const withTax = `update receipts set status = 'open', finalized_at = now(), gross_cents = 2000,
      open_cents = 2000, file_id = $2, file_sha256 = $3, retain_until = '2035-12-31',
      rc_base_cents = 2000, rc_tax_cents = 380, rc_period = $4 where id = $1`;
    await expect(refused(workspaceA, withTax, [id, fileId, HASH, '2027-5'])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(refused(workspaceA, withTax, [id, fileId, HASH, '2027-Q1'])).resolves.toBeTruthy();
  });
});

describe('foreign currency and § 13b', () => {
  it('R-BEL-05: a rate comes with its source, only on a receipt in foreign currency', async () => {
    const id = await insertFinalized(workspaceA, categoryA);
    // EUR receipt: no rate at all.
    await expect(
      refused(
        workspaceA,
        "update receipts set exchange_rate = '1.070000', exchange_rate_source = 'payment' where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const foreign = await insertDraft(workspaceA);
    await refused(
      workspaceA,
      "update receipts set original_amount_cents = 10000, original_currency = 'USD' where id = $1",
      [foreign],
    );
    for (const [rate, source] of [
      ['1.070000', null],
      [null, 'payment'],
      ['1.07', 'payment'],
      ['1.070000', 'bank'],
    ] as const) {
      await expect(
        refused(
          workspaceA,
          'update receipts set exchange_rate = $2, exchange_rate_source = $3 where id = $1',
          [foreign, rate, source],
        ),
        `${String(rate)} ${String(source)}`,
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
    await expect(
      refused(
        workspaceA,
        "update receipts set exchange_rate = '1.069862', exchange_rate_source = 'payment' where id = $1",
        [foreign],
      ),
    ).resolves.toBeTruthy();
  });

  it('R-KU-09: the entered base needs § 13b in foreign currency; assumptions only when finalized', async () => {
    const id = await insertDraft(workspaceA);
    await expect(
      refused(workspaceA, 'update receipts set rc_base_input_cents = 9310 where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      refused(
        workspaceA,
        "update receipts set rc_assumptions = '{service_date_missing}' where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await refused(
      workspaceA,
      `update receipts set reverse_charge = 'third_country', original_amount_cents = 10000,
         original_currency = 'USD', rc_base_input_cents = 9310 where id = $1`,
      [id],
    );
    await expect(
      refused(workspaceA, "update receipts set rc_assumptions = '{guessed}' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('a finalized receipt', () => {
  it('R-BEL-03: content and items cannot change, it cannot be deleted', async () => {
    const id = await insertFinalized(workspaceA, categoryA);
    for (const change of [
      'gross_cents = 3600',
      "counterparty_name = 'Anderer Laden'",
      "receipt_date = '2027-03-05'",
      "direction = 'income'",
      'file_id = null, file_sha256 = null',
      'finalized_at = null',
      "notes = 'nachträglich'",
      "tags = '{neu}'",
    ]) {
      await expect(
        refused(workspaceA, `update receipts set ${change} where id = $1`, [id]),
        change,
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
    await expect(
      refused(workspaceA, 'update receipt_items set amount_cents = 1 where receipt_id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      refused(workspaceA, 'delete from receipt_items where receipt_id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 3, categoryA, 100)),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      refused(workspaceA, 'delete from receipts where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('payments change only the open amount and the status, within the total', async () => {
    const id = await insertFinalized(workspaceA, categoryA);
    await refused(
      workspaceA,
      "update receipts set open_cents = 1000, status = 'partially_paid' where id = $1",
      [id],
    );
    await refused(workspaceA, "update receipts set open_cents = 0, status = 'paid' where id = $1", [
      id,
    ]);
    await expect(
      refused(workspaceA, 'update receipts set open_cents = -1 where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      refused(workspaceA, 'update receipts set open_cents = 3501 where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      refused(workspaceA, "update receipts set open_cents = 5, status = 'paid' where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('R-BEL-03: is cancelled with a reason, only unpaid, and stays cancelled', async () => {
    const CANCEL = `update receipts set status = 'cancelled', cancelled_at = now(),
      cancel_reason = $2 where id = $1`;
    const paid = await insertFinalized(workspaceA, categoryA);
    await refused(
      workspaceA,
      "update receipts set open_cents = 1000, status = 'partially_paid' where id = $1",
      [paid],
    );
    await expect(refused(workspaceA, CANCEL, [paid, 'Falscher Betrag'])).rejects.toMatchObject({
      code: IMMUTABLE,
    });

    const id = await insertFinalized(workspaceA, categoryA);
    await expect(refused(workspaceA, CANCEL, [id, null])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await refused(workspaceA, CANCEL, [id, 'Falscher Betrag']);
    for (const change of [
      "status = 'open', cancelled_at = null, cancel_reason = null",
      "cancel_reason = 'anders'",
      'open_cents = 0',
    ]) {
      await expect(
        refused(workspaceA, `update receipts set ${change} where id = $1`, [id]),
        change,
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('R-BEL-03: only a cancelled receipt can be entered again', async () => {
    const open = await insertFinalized(workspaceA, categoryA);
    const replace = (target: string) =>
      refused(
        workspaceA,
        `insert into receipts (id, workspace_id, replaces_receipt_id) values ($1, $2, $3)`,
        [uuidv7(), workspaceA, target],
      );
    await expect(replace(open)).rejects.toMatchObject({ code: IMMUTABLE });
    await refused(
      workspaceA,
      "update receipts set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Doppelt' where id = $1",
      [open],
    );
    await expect(replace(open)).resolves.toBeTruthy();
  });
});

describe('items', () => {
  it('R-BEL-10: the private part is a percentage and never more than the amount', async () => {
    const id = await insertDraft(workspaceA);
    const item = (pct: number, privateCents: number, amount: number | null = 1000) =>
      refused(
        workspaceA,
        `insert into receipt_items
           (id, workspace_id, receipt_id, position, category_id, amount_cents, private_share_pct, private_cents)
         values ($1, $2, $3, (select coalesce(max(position), 0) + 1 from receipt_items where receipt_id = $3),
                 $4, $5, $6, $7)`,
        [uuidv7(), workspaceA, id, categoryA, amount, pct, privateCents],
      );
    await expect(item(30, 300)).resolves.toBeTruthy();
    await expect(item(101, 300)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(item(30, 1001)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(item(0, 1)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(item(0, 0, 0)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('R-BEL-04: the stated tax is information – rate and amount together, within the amount', async () => {
    const id = await insertDraft(workspaceA);
    const item = (rate: number | null, tax: number | null) =>
      refused(
        workspaceA,
        `insert into receipt_items
           (id, workspace_id, receipt_id, position, category_id, amount_cents, stated_tax_rate_bp, stated_tax_cents)
         values ($1, $2, $3, (select coalesce(max(position), 0) + 1 from receipt_items where receipt_id = $3),
                 $4, 1190, $5, $6)`,
        [uuidv7(), workspaceA, id, categoryA, rate, tax],
      );
    await expect(item(1900, 190)).resolves.toBeTruthy();
    await expect(item(1900, null)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(item(1900, 1191)).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('workspaces', () => {
  it('one workspace sees and changes nothing of the other', async () => {
    const id = await insertFinalized(workspaceA, categoryA);
    const seen = await inWorkspace(workspaceB, (c) =>
      c.query('select 1 from receipts where id = $1', [id]),
    );
    expect(seen.rowCount).toBe(0);
    const items = await inWorkspace(workspaceB, (c) =>
      c.query('select 1 from receipt_items where receipt_id = $1', [id]),
    );
    expect(items.rowCount).toBe(0);
    const changed = await inWorkspace(workspaceB, (c) =>
      c.query("update receipts set status = 'paid', open_cents = 0 where id = $1", [id]),
    );
    expect(changed.rowCount).toBe(0);
  });

  it('an item takes neither a receipt nor a category of another workspace', async () => {
    const draftA = await insertDraft(workspaceA);
    const draftB = await insertDraft(workspaceB);
    await expect(
      inWorkspace(workspaceB, (c) => insertItem(c, workspaceB, draftA, 1, categoryB, 100)),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceB, (c) => insertItem(c, workspaceB, draftB, 1, categoryA, 100)),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceB, (c) => insertItem(c, workspaceB, draftB, 1, categoryB, 100)),
    ).resolves.toBeTruthy();
  });

  it('a receipt takes neither a bank line nor a cancelled receipt of another workspace', async () => {
    const accountId = uuidv7();
    const transactionId = uuidv7();
    await inWorkspace(workspaceA, async (c) => {
      await c.query(
        `insert into payment_accounts (id, workspace_id, name, kind) values ($1, $2, 'Barkasse Test', 'cash')`,
        [accountId, workspaceA],
      );
      await c.query(
        `insert into transactions
           (id, workspace_id, account_id, booking_date, counterparty_name, type, amount_cents, open_cents)
         values ($1, $2, $3, '2027-06-03', 'Copyshop Wik', 'cash', -500, 500)`,
        [transactionId, workspaceA, accountId],
      );
    });
    const fromLine = (workspaceId: string) =>
      refused(
        workspaceId,
        `insert into receipts (id, workspace_id, source, source_transaction_id)
         values ($1, $2, 'transaction', $3)`,
        [uuidv7(), workspaceId, transactionId],
      );
    await expect(fromLine(workspaceB)).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(fromLine(workspaceA)).resolves.toBeTruthy();

    const cancelled = await insertFinalized(workspaceA, categoryA);
    await refused(
      workspaceA,
      "update receipts set status = 'cancelled', cancelled_at = now(), cancel_reason = 'Doppelt' where id = $1",
      [cancelled],
    );
    await expect(
      refused(
        workspaceB,
        'insert into receipts (id, workspace_id, replaces_receipt_id) values ($1, $2, $3)',
        [uuidv7(), workspaceB, cancelled],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('nobody empties the tables', async () => {
    await expect(app.query('truncate receipt_items')).rejects.toBeTruthy();
    await expect(app.query('truncate receipts cascade')).rejects.toBeTruthy();
  });
});
