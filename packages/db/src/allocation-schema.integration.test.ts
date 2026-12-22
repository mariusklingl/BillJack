// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for allocations, suggestions, rules and year locks (migration allocation_guards) –
// an allocation is never changed (R-ZUO-06), the sum on a bank line stays within its amount
// (R-ZUO-02), a locked year takes nothing (R-ZUO-08), workspaces never mix.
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
const SHA = 'a'.repeat(64);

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

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query<{ id: string }>(sql, values));

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 1200, 'application/pdf', $4, 'dokument.pdf')`,
    [id, workspaceId, SHA, `test/${id}`],
  );
  return id;
}

async function insertAccount(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into payment_accounts (id, workspace_id, name, kind) values ($1, $2, $3, 'bank')`,
    [id, workspaceId, `Geschäftskonto ${id.slice(-6)}`],
  );
  return id;
}

/** A manual bank line (signed amount) booked on 2027-06-10. */
async function insertTransaction(
  workspaceId: string,
  accountId: string,
  amountCents: number,
): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into transactions
       (id, workspace_id, account_id, booking_date, counterparty_name, type, amount_cents, open_cents)
     values ($1, $2, $3, '2027-06-10', 'Tischlerei Holzwerk GmbH', 'transfer', $4, $5)`,
    [id, workspaceId, accountId, amountCents, Math.abs(amountCents)],
  );
  return id;
}

const FINALIZE_INVOICE = `update invoices set
    status = 'open', number = $2, finalized_at = now(), invoice_date = '2027-06-01',
    service_date = '2027-05-31',
    recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
    issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
    header_text_resolved = '', footer_text_resolved = '',
    net_cents = $4, gross_cents = $4, open_cents = $4,
    pdf_file_id = $3, pdf_sha256 = '${SHA}', retain_until = '2035-12-31'
  where id = $1`;

let sequence = 0;

/** An invoice of `grossCents` with one item; finalized unless `draft`. */
async function insertInvoice(
  workspaceId: string,
  grossCents = 39_99,
  options: { draft?: boolean } = {},
): Promise<string> {
  const id = uuidv7();
  const fileId = await insertFile(workspaceId);
  sequence += 1;
  await inWorkspace(workspaceId, async (c) => {
    await c.query(
      "insert into invoices (id, workspace_id, subject) values ($1, $2, 'Website-Pflege Juni')",
      [id, workspaceId],
    );
    await c.query(
      `insert into invoice_items
         (id, workspace_id, invoice_id, position, name, quantity, unit_price_cents, net_cents, gross_cents)
       values ($1, $2, $3, 1, 'Website-Pflege', 1, $4, $4, $4)`,
      [uuidv7(), workspaceId, id, grossCents],
    );
    if (!options.draft) {
      await c.query(FINALIZE_INVOICE, [id, `RE-${String(9000 + sequence)}`, fileId, grossCents]);
    }
  });
  return id;
}

async function insertCategory(workspaceId: string, allowsDirect: boolean): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into categories (id, workspace_id, name, group_key, direction, euer_position, allows_direct)
     values ($1, $2, $3, 'private', 'private_deposit', 'euer.privat.einlagen', $4)`,
    [id, workspaceId, `Privateinlage ${id.slice(-6)}`, allowsDirect],
  );
  return id;
}

const FINALIZE_RECEIPT = `update receipts set
    status = 'open', finalized_at = now(), gross_cents = $2, open_cents = $2,
    file_id = $3, file_sha256 = '${SHA}', retain_until = '2035-12-31'
  where id = $1`;

/** An expense receipt of `grossCents` with one item; finalized unless `draft`. */
async function insertReceipt(
  workspaceId: string,
  grossCents: number,
  options: { draft?: boolean } = {},
): Promise<string> {
  const id = uuidv7();
  const fileId = await insertFile(workspaceId);
  const category = await insertCategory(workspaceId, true);
  await inWorkspace(workspaceId, async (c) => {
    await c.query(
      `insert into receipts (id, workspace_id, counterparty_name, receipt_date)
       values ($1, $2, 'Papierhaus Nord', '2027-06-04')`,
      [id, workspaceId],
    );
    await c.query(
      `insert into receipt_items (id, workspace_id, receipt_id, position, category_id, amount_cents)
       values ($1, $2, $3, 1, $4, $5)`,
      [uuidv7(), workspaceId, id, category, grossCents],
    );
    if (!options.draft) await c.query(FINALIZE_RECEIPT, [id, grossCents, fileId]);
  });
  return id;
}

interface AllocationRow {
  id?: string;
  workspaceId?: string;
  transactionId?: string | null;
  accountId?: string | null;
  targetType?: 'invoice' | 'receipt' | 'category';
  invoiceId?: string | null;
  receiptId?: string | null;
  categoryId?: string | null;
  amountCents: number;
  kind?: string;
  recognizedOn?: string;
  recognizedReason?: string | null;
  reverses?: string | null;
  note?: string | null;
  source?: string;
}

/** Inserts one allocation row as the service would; returns its ID. */
async function insertAllocation(row: AllocationRow, workspaceId = workspaceA): Promise<string> {
  const id = row.id ?? uuidv7();
  await run(
    workspaceId,
    `insert into allocations
       (id, workspace_id, transaction_id, account_id, target_type, invoice_id, receipt_id,
        category_id, amount_cents, kind, recognized_on, recognized_reason,
        reverses_allocation_id, note, source)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
    [
      id,
      row.workspaceId ?? workspaceId,
      row.transactionId ?? null,
      row.accountId ?? null,
      row.targetType ?? 'invoice',
      row.invoiceId ?? null,
      row.receiptId ?? null,
      row.categoryId ?? null,
      row.amountCents,
      row.kind ?? 'payment',
      row.recognizedOn ?? '2027-06-10',
      row.recognizedReason ?? null,
      row.reverses ?? null,
      row.note ?? null,
      row.source ?? 'manual',
    ],
  );
  return id;
}

let account: string;
let accountB: string;
let direct: string;
let noDirect: string;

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
  account = await insertAccount(workspaceA);
  accountB = await insertAccount(workspaceB);
  direct = await insertCategory(workspaceA, true);
  noDirect = await insertCategory(workspaceA, false);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

/** A bank line of +`amount` and an invoice of `gross`, both in workspace A. */
async function lineAndInvoice(amount: number, gross = amount) {
  const transactionId = await insertTransaction(workspaceA, account, amount);
  const invoiceId = await insertInvoice(workspaceA, gross);
  return { transactionId, invoiceId };
}

describe('allocations are records (R-ZUO-06)', () => {
  it('R-ZUO-06: an allocation cannot be updated or deleted, also not by the owner of the table', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    const id = await insertAllocation({
      transactionId,
      accountId: account,
      invoiceId,
      amountCents: 39_99,
    });
    await expect(
      run(workspaceA, 'update allocations set note = $2 where id = $1', [id, 'geändert']),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      run(workspaceA, 'delete from allocations where id = $1', [id]),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    const admin = new pg.Client({ connectionString: database.migratorUrl });
    await admin.connect();
    try {
      await expect(
        admin.query('update allocations set amount_cents = 1 where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(
        admin.query('delete from allocations where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(admin.query('truncate allocations cascade')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await admin.end();
    }
  });

  it('R-ZUO-06: a counter-entry mirrors its allocation exactly and exists once', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    const id = await insertAllocation({
      transactionId,
      accountId: account,
      invoiceId,
      amountCents: 39_99,
    });
    const base = { transactionId, accountId: account, invoiceId, reverses: id };
    // Wrong amount, wrong day, wrong target: refused.
    await expect(insertAllocation({ ...base, amountCents: -39_00 })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(
      insertAllocation({
        ...base,
        amountCents: -39_99,
        recognizedOn: '2027-06-11',
        recognizedReason: 'x',
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const other = await insertInvoice(workspaceA);
    await expect(
      insertAllocation({ ...base, invoiceId: other, amountCents: -39_99 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });

    const reversal = await insertAllocation({ ...base, amountCents: -39_99 });
    await expect(insertAllocation({ ...base, amountCents: -39_99 })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    // The unique index is the net below the trigger (two releases at the same moment).
    const index = await app.query<{ indexdef: string }>(
      "select indexdef from pg_indexes where indexname = 'allocations_reverses_unique'",
    );
    expect(index.rows[0]?.indexdef).toContain('UNIQUE');
    // A counter-entry itself cannot be released.
    await expect(
      insertAllocation({ ...base, reverses: reversal, amountCents: 39_99 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('the sum on a bank line (R-ZUO-02)', () => {
  it('R-ZUO-02: allocations never exceed the bank line; a counter-entry frees the amount again', async () => {
    const transactionId = await insertTransaction(workspaceA, account, 79_98);
    const first = await insertInvoice(workspaceA, 39_99);
    const second = await insertInvoice(workspaceA, 39_99);
    const third = await insertInvoice(workspaceA, 39_99);
    const line = { transactionId, accountId: account };
    const a = await insertAllocation({ ...line, invoiceId: first, amountCents: 39_99 });
    await insertAllocation({ ...line, invoiceId: second, amountCents: 39_99 });
    await expect(
      insertAllocation({ ...line, invoiceId: third, amountCents: 1 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await insertAllocation({ ...line, invoiceId: first, reverses: a, amountCents: -39_99 });
    await insertAllocation({ ...line, invoiceId: third, amountCents: 39_99 });
  });

  it('R-ZUO-02: works for money out as well (negative amounts)', async () => {
    const transactionId = await insertTransaction(workspaceA, account, -50_00);
    const line = { transactionId, accountId: account, targetType: 'category' as const };
    await insertAllocation({ ...line, categoryId: direct, kind: 'direct', amountCents: -30_00 });
    await expect(
      insertAllocation({ ...line, categoryId: direct, kind: 'direct', amountCents: -20_01 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await insertAllocation({ ...line, categoryId: direct, kind: 'direct', amountCents: -20_00 });
  });

  it('R-ZUO-03: an allocation carries the sign of its bank line', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    await expect(
      insertAllocation({ transactionId, accountId: account, invoiceId, amountCents: -39_99 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('refuses an ignored bank line and a wrong account', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    await expect(
      insertAllocation({ transactionId, accountId: accountB, invoiceId, amountCents: 39_99 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await run(
      workspaceA,
      "update transactions set state = 'ignored', ignore_reason = 'own_transfer' where id = $1",
      [transactionId],
    );
    await expect(
      insertAllocation({ transactionId, accountId: account, invoiceId, amountCents: 39_99 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('targets and kinds (R-ZUO-01, R-ZUO-04, R-ZUO-05)', () => {
  it('R-ZUO-01: exactly the one target that target_type names, also with NULL', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    const line = { transactionId, accountId: account, amountCents: 1_00 };
    await expect(insertAllocation({ ...line })).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertAllocation({ ...line, invoiceId, categoryId: direct }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertAllocation({ ...line, targetType: 'receipt', invoiceId }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('bank line and account come together; kinds fit their targets', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    // An account without a bank line (NULL on one side only).
    await expect(
      insertAllocation({
        accountId: account,
        invoiceId,
        kind: 'writeoff',
        note: 'Rundung',
        amountCents: 9,
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // A bank line without its account is refused as well (the guard sees the mismatch first).
    await expect(
      insertAllocation({ transactionId, accountId: null, invoiceId, amountCents: 1_00 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    // A write-off has no bank line; a direct booking needs one and a category.
    await expect(
      insertAllocation({
        transactionId,
        accountId: account,
        invoiceId,
        kind: 'writeoff',
        note: 'Rundung',
        amountCents: 9,
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertAllocation({
        transactionId,
        accountId: account,
        invoiceId,
        kind: 'direct',
        amountCents: 1_00,
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertAllocation({
        targetType: 'receipt',
        receiptId: await insertReceipt(workspaceA, 5_00),
        kind: 'discount',
        note: 'Skonto',
        amountCents: 1_00,
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('R-ZUO-04: a write-off names its reason', async () => {
    const invoiceId = await insertInvoice(workspaceA, 39_99);
    await expect(
      insertAllocation({ invoiceId, kind: 'writeoff', amountCents: 9 }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await insertAllocation({
      invoiceId,
      kind: 'writeoff',
      amountCents: 9,
      note: 'Bankgebühr des Kunden',
    });
  });

  it('R-ZUO-05: a direct booking only on a category that allows it', async () => {
    const transactionId = await insertTransaction(workspaceA, account, 500_00);
    const line = {
      transactionId,
      accountId: account,
      targetType: 'category' as const,
      kind: 'direct',
    };
    await expect(
      insertAllocation({ ...line, categoryId: noDirect, amountCents: 500_00 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await insertAllocation({ ...line, categoryId: direct, amountCents: 500_00 });
  });

  it('R-KOR-05: payments go to finalized invoices, refunds only to corrections', async () => {
    const transactionId = await insertTransaction(workspaceA, account, 39_99);
    const draft = await insertInvoice(workspaceA, 39_99, { draft: true });
    await expect(
      insertAllocation({ transactionId, accountId: account, invoiceId: draft, amountCents: 39_99 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const outgoing = await insertTransaction(workspaceA, account, -10_00);
    const invoiceId = await insertInvoice(workspaceA, 39_99);
    await expect(
      insertAllocation({
        transactionId: outgoing,
        accountId: account,
        invoiceId,
        kind: 'refund',
        amountCents: -10_00,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-ZUO-07: a recognition day other than the booking day needs a reason', async () => {
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    const line = { transactionId, accountId: account, invoiceId, amountCents: 39_99 };
    await expect(insertAllocation({ ...line, recognizedOn: '2027-06-30' })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await insertAllocation({
      ...line,
      recognizedOn: '2027-06-30',
      recognizedReason: 'ten_day_rule',
    });
  });

  it('R-BEL-06: the payment method of a receipt books its payment once', async () => {
    const receiptId = await insertReceipt(workspaceA, 12_00);
    const first = await insertTransaction(workspaceA, account, -12_00);
    const second = await insertTransaction(workspaceA, account, -12_00);
    const row = {
      targetType: 'receipt' as const,
      receiptId,
      amountCents: -12_00,
      source: 'receipt_payment',
    };
    const id = await insertAllocation({ ...row, transactionId: first, accountId: account });
    await expect(
      insertAllocation({ ...row, transactionId: second, accountId: account }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    // Released, the receipt is paid by hand (`manual`), never booked automatically again.
    await insertAllocation({
      ...row,
      transactionId: first,
      accountId: account,
      amountCents: 12_00,
      reverses: id,
    });
    await expect(
      insertAllocation({ ...row, transactionId: second, accountId: account }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    await insertAllocation({ ...row, source: 'manual', transactionId: second, accountId: account });
  });

  it('a draft or cancelled receipt takes no allocation', async () => {
    const receiptId = await insertReceipt(workspaceA, 12_00, { draft: true });
    const transactionId = await insertTransaction(workspaceA, account, -12_00);
    await expect(
      insertAllocation({
        transactionId,
        accountId: account,
        targetType: 'receipt',
        receiptId,
        amountCents: -12_00,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('workspaces never mix', () => {
  it('neither bank line nor target of another workspace can be used', async () => {
    const foreignLine = await insertTransaction(workspaceB, accountB, 39_99);
    const foreignInvoice = await insertInvoice(workspaceB, 39_99);
    const { transactionId, invoiceId } = await lineAndInvoice(39_99);
    await expect(
      insertAllocation({
        transactionId: foreignLine,
        accountId: accountB,
        invoiceId,
        amountCents: 39_99,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertAllocation({
        transactionId,
        accountId: account,
        invoiceId: foreignInvoice,
        amountCents: 39_99,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    // A row claiming the other workspace: the guard finds the bank line in another workspace;
    // without a bank line, row-level security refuses it.
    await expect(
      insertAllocation({
        workspaceId: workspaceB,
        transactionId,
        accountId: account,
        invoiceId,
        amountCents: 39_99,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertAllocation({
        workspaceId: workspaceB,
        invoiceId,
        kind: 'writeoff',
        note: 'Rundung',
        amountCents: 9,
      }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|42501)$/) as unknown });
  });
});

describe('year locks (R-ZUO-08)', () => {
  it('R-ZUO-08: no new allocation and no release in a locked year; a lock stays', async () => {
    const workspace = uuidv7();
    await app.query('insert into workspaces (id, name) values ($1, $2)', [
      workspace,
      'Gesperrte Werkstatt',
    ]);
    const lockedAccount = await insertAccount(workspace);
    const transactionId = await insertTransaction(workspace, lockedAccount, 79_98);
    const first = await insertInvoice(workspace, 39_99);
    const second = await insertInvoice(workspace, 39_99);
    const line = { transactionId, accountId: lockedAccount };
    const a = await insertAllocation({ ...line, invoiceId: first, amountCents: 39_99 }, workspace);

    await run(workspace, 'insert into period_locks (workspace_id, tax_year) values ($1, 2027)', [
      workspace,
    ]);
    await expect(
      insertAllocation({ ...line, invoiceId: second, amountCents: 39_99 }, workspace),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertAllocation({ ...line, invoiceId: first, reverses: a, amountCents: -39_99 }, workspace),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    // Another year of the same workspace, and the same year of another workspace, stay open.
    await insertAllocation(
      {
        ...line,
        invoiceId: second,
        amountCents: 39_99,
        recognizedOn: '2028-01-05',
        recognizedReason: 'Vorauszahlung',
      },
      workspace,
    );
    const { transactionId: lineA, invoiceId: invoiceA } = await lineAndInvoice(39_99);
    await insertAllocation({
      transactionId: lineA,
      accountId: account,
      invoiceId: invoiceA,
      amountCents: 39_99,
    });

    await expect(
      run(workspace, 'delete from period_locks where workspace_id = $1', [workspace]),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    const admin = new pg.Client({ connectionString: database.migratorUrl });
    await admin.connect();
    try {
      await expect(
        admin.query('delete from period_locks where workspace_id = $1', [workspace]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(
        admin.query('update period_locks set tax_year = 2026 where workspace_id = $1', [workspace]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    } finally {
      await admin.end();
    }
  });

  it('a year outside 2000–2100 cannot be locked', async () => {
    await expect(
      run(workspaceA, 'insert into period_locks (workspace_id, tax_year) values ($1, 1999)', [
        workspaceA,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('suggestions and rules', () => {
  const insertSuggestion = (status = 'open', decidedAt: string | null = null, source = 'rule') =>
    run(
      workspaceA,
      `insert into suggestions (id, workspace_id, capability, source, confidence, subject_type,
         subject_id, proposal, proposal_key, reason, status, decided_at)
       values ($1, $2, 'match', $3, 85, 'transaction', $4, '{"kind":"match","targets":[]}'::jsonb,
               'k', '[{"code":"amount_exact","points":30}]'::jsonb, $5, $6)
       returning id`,
      [uuidv7(), workspaceA, source, uuidv7(), status, decidedAt],
    );

  it('decided ⇔ with a moment of decision, also with NULL; source is rule or model:<id>', async () => {
    await expect(insertSuggestion('accepted', null)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertSuggestion('open', '2027-06-10T10:00:00Z')).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertSuggestion('open', null, 'freitext')).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await insertSuggestion('open', null, 'model:claude-sonnet');
  });

  it('an open suggestion may be re-scored and decided; then it stays; it is never deleted', async () => {
    const result = await insertSuggestion();
    const id = result.rows[0]?.id;
    await run(workspaceA, 'update suggestions set confidence = 90 where id = $1', [id]);
    await expect(
      run(workspaceA, "update suggestions set proposal_key = 'x' where id = $1", [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await run(
      workspaceA,
      "update suggestions set status = 'rejected', decided_at = now() where id = $1",
      [id],
    );
    await expect(
      run(workspaceA, "update suggestions set status = 'open', decided_at = null where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, 'delete from suggestions where id = $1', [id]),
    ).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
  });

  it('a rule applies automatically only as a direct booking, and is never deleted', async () => {
    const insertRule = (action: string, autoApply: boolean) =>
      run(
        workspaceA,
        `insert into allocation_rules (id, workspace_id, name, conditions, action, auto_apply)
         values ($1, $2, 'Privateinlage', '{"all":[]}'::jsonb, $3::jsonb, $4) returning id`,
        [uuidv7(), workspaceA, action, autoApply],
      );
    await expect(
      insertRule(`{"kind":"contact","contactId":"${uuidv7()}"}`, true),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const rule = await insertRule(`{"kind":"direct","categoryId":"${direct}"}`, true);
    await expect(
      run(workspaceA, 'delete from allocation_rules where id = $1', [rule.rows[0]?.id]),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
  });
});
