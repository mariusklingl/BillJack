// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for fixed assets (migration assets_guards) – an asset comes from an item of a
// finalized expense receipt and copies its amounts (R-AFA-01), its core never changes, its terms
// only while no booking lies in a locked year, a disposal is written once and never into a locked
// year (R-AFA-03, R-ZUO-08), a booked asset is never removed, a link names a depreciation of its
// year and never changes, workspaces never mix. Invented data only.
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
const SHA = 'c'.repeat(64);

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

async function newWorkspace(name: string): Promise<string> {
  const id = uuidv7();
  await app.query('insert into workspaces (id, name) values ($1, $2)', [id, name]);
  return id;
}

async function insertCategory(
  workspaceId: string,
  direction: 'expense' | 'income' = 'expense',
): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into categories (id, workspace_id, name, group_key, direction, euer_position, allows_direct)
     values ($1, $2, $3, 'assets', $4, $5, false)`,
    [
      id,
      workspaceId,
      `Abschreibung ${id.slice(-6)}`,
      direction,
      direction === 'expense' ? 'euer.ba.afa_beweglich' : 'euer.be.ku',
    ],
  );
  return id;
}

interface ReceiptOptions {
  readonly draft?: boolean;
  readonly cancelled?: boolean;
  readonly direction?: 'expense' | 'income';
  readonly privateSharePct?: number;
}

/** A receipt with one item of `grossCents` (finalized unless `draft`). */
async function insertReceipt(
  workspaceId: string,
  grossCents: number,
  options: ReceiptOptions = {},
): Promise<{ receiptId: string; itemId: string; categoryId: string }> {
  const receiptId = uuidv7();
  const itemId = uuidv7();
  const fileId = uuidv7();
  const categoryId = await insertCategory(workspaceId, options.direction ?? 'expense');
  const pct = options.privateSharePct ?? 0;
  await inWorkspace(workspaceId, async (c) => {
    await c.query(
      `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
       values ($1, $2, $3, 1200, 'application/pdf', $4, 'beleg.pdf')`,
      [fileId, workspaceId, SHA, `test/${fileId}`],
    );
    await c.query(
      `insert into receipts (id, workspace_id, direction, counterparty_name, receipt_date)
       values ($1, $2, $3, 'Rechnerhaus Nord GmbH', '2026-07-14')`,
      [receiptId, workspaceId, options.direction ?? 'expense'],
    );
    await c.query(
      `insert into receipt_items
         (id, workspace_id, receipt_id, position, category_id, amount_cents, private_share_pct, private_cents)
       values ($1, $2, $3, 1, $4, $5, $6, $7)`,
      [
        itemId,
        workspaceId,
        receiptId,
        categoryId,
        grossCents,
        pct,
        Math.round((grossCents * pct) / 100),
      ],
    );
    if (!options.draft) {
      await c.query(
        `update receipts set status = 'open', finalized_at = now(), gross_cents = $2,
           open_cents = $2, file_id = $3, file_sha256 = '${SHA}', retain_until = '2036-12-31'
         where id = $1`,
        [receiptId, grossCents, fileId],
      );
    }
    if (options.cancelled) {
      await c.query(
        `update receipts set status = 'cancelled', cancelled_at = now(),
           cancel_reason = 'Doppelt erfasst' where id = $1`,
        [receiptId],
      );
    }
  });
  return { receiptId, itemId, categoryId };
}

interface AssetInput {
  readonly receiptId: string;
  readonly itemId: string;
  readonly categoryId: string;
  readonly costCents: number;
  readonly privateSharePct?: number;
  readonly privateCents?: number;
  readonly acquiredOn?: string;
  readonly method?: string;
  readonly life?: number | null;
}

async function insertAsset(workspaceId: string, input: AssetInput): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into fixed_assets
       (id, workspace_id, receipt_id, receipt_item_id, cost_cents, private_share_pct, private_cents,
        name, acquired_on, method, useful_life_months, category_id)
     values ($1, $2, $3, $4, $5, $6, $7, 'Notebook 14 Zoll', $8, $9, $10, $11)`,
    [
      id,
      workspaceId,
      input.receiptId,
      input.itemId,
      input.costCents,
      input.privateSharePct ?? 0,
      input.privateCents ?? 0,
      input.acquiredOn ?? '2026-07-14',
      input.method ?? 'linear',
      input.life === undefined ? 36 : input.life,
      input.categoryId,
    ],
  );
  return id;
}

/** A finalized receipt with its asset. */
async function assetOf(workspaceId: string, costCents = 1500_00, acquiredOn = '2026-07-14') {
  const receipt = await insertReceipt(workspaceId, costCents);
  const id = await insertAsset(workspaceId, { ...receipt, costCents, acquiredOn });
  return { id, ...receipt };
}

/** A depreciation allocation on `categoryId`, linked to the asset unless `link` is false. */
async function book(
  workspaceId: string,
  asset: { id: string; categoryId: string },
  recognizedOn: string,
  amountCents = -250_00,
): Promise<string> {
  const allocationId = uuidv7();
  await run(
    workspaceId,
    `insert into allocations (id, workspace_id, target_type, category_id, amount_cents, kind, recognized_on)
     values ($1, $2, 'category', $3, $4, 'depreciation', $5)`,
    [allocationId, workspaceId, asset.categoryId, amountCents, recognizedOn],
  );
  await run(
    workspaceId,
    `insert into fixed_asset_bookings (id, workspace_id, asset_id, allocation_id, tax_year)
     values (gen_random_uuid(), $1, $2, $3, $4)`,
    [workspaceId, asset.id, allocationId, Number(recognizedOn.slice(0, 4))],
  );
  return allocationId;
}

const lockYear = (workspaceId: string, year: number) =>
  run(workspaceId, 'insert into period_locks (workspace_id, tax_year) values ($1, $2)', [
    workspaceId,
    year,
  ]);

/** A payment of the receipt from a bank line booked on `day`. */
async function pay(workspaceId: string, receiptId: string, cents: number, day: string) {
  const accountId = uuidv7();
  const transactionId = uuidv7();
  await run(
    workspaceId,
    `insert into payment_accounts (id, workspace_id, name, kind) values ($1, $2, $3, 'bank')`,
    [accountId, workspaceId, `Geschäftskonto ${accountId.slice(-6)}`],
  );
  await run(
    workspaceId,
    `insert into transactions
       (id, workspace_id, account_id, booking_date, counterparty_name, type, amount_cents, open_cents)
     values ($1, $2, $3, $4, 'Rechnerhaus Nord GmbH', 'transfer', $5, $6)`,
    [transactionId, workspaceId, accountId, day, -cents, cents],
  );
  await run(
    workspaceId,
    `insert into allocations
       (id, workspace_id, transaction_id, account_id, target_type, receipt_id, amount_cents, kind, recognized_on)
     values ($1, $2, $3, $4, 'receipt', $5, $6, 'payment', $7)`,
    [uuidv7(), workspaceId, transactionId, accountId, receiptId, -cents, day],
  );
}

const update = (workspaceId: string, id: string, set: string, values: unknown[] = []) =>
  run(workspaceId, `update fixed_assets set ${set} where id = $1`, [id, ...values]);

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

describe('an asset comes from an item of a finalized expense receipt (R-AFA-01)', () => {
  it('R-AFA-01: a finalized expense item becomes an asset, once', async () => {
    const receipt = await insertReceipt(workspaceA, 1500_00);
    await insertAsset(workspaceA, { ...receipt, costCents: 1500_00 });
    await expect(insertAsset(workspaceA, { ...receipt, costCents: 1500_00 })).rejects.toMatchObject(
      { code: UNIQUE_VIOLATION },
    );
  });

  it('R-AFA-01: drafts, cancelled and income receipts are refused', async () => {
    for (const options of [
      { draft: true },
      { cancelled: true },
      { direction: 'income' as const },
    ]) {
      const receipt = await insertReceipt(workspaceA, 1500_00, options);
      const category = await insertCategory(workspaceA);
      await expect(
        insertAsset(workspaceA, { ...receipt, categoryId: category, costCents: 1500_00 }),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('R-AFA-01: cost and private share are exactly those of the item', async () => {
    const receipt = await insertReceipt(workspaceA, 1500_00, { privateSharePct: 20 });
    await expect(
      insertAsset(workspaceA, {
        ...receipt,
        costCents: 1400_00,
        privateSharePct: 20,
        privateCents: 300_00,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(insertAsset(workspaceA, { ...receipt, costCents: 1500_00 })).rejects.toMatchObject(
      { code: IMMUTABLE },
    );
    await insertAsset(workspaceA, {
      ...receipt,
      costCents: 1500_00,
      privateSharePct: 20,
      privateCents: 300_00,
    });
  });

  it('the item and the category must belong to the workspace; an income category is refused', async () => {
    const foreign = await insertReceipt(workspaceB, 1500_00);
    const own = await insertCategory(workspaceA);
    await expect(
      insertAsset(workspaceA, { ...foreign, categoryId: own, costCents: 1500_00 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const receipt = await insertReceipt(workspaceA, 1500_00);
    const foreignCategory = await insertCategory(workspaceB);
    await expect(
      insertAsset(workspaceA, { ...receipt, categoryId: foreignCategory, costCents: 1500_00 }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|23503)$/) as unknown });
    const income = await insertCategory(workspaceA, 'income');
    await expect(
      insertAsset(workspaceA, { ...receipt, categoryId: income, costCents: 1500_00 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('method and useful life go together (with NULL)', async () => {
    const cases: [string, number | null, boolean][] = [
      ['linear', null, false],
      ['linear', 0, false],
      ['linear', 1201, false],
      ['gwg', 12, false],
      ['one_year_digital', null, false],
      ['one_year_digital', 24, false],
      ['pool', 60, false],
      ['gwg', null, true],
      ['one_year_digital', 12, true],
    ];
    for (const [method, life, ok] of cases) {
      const receipt = await insertReceipt(workspaceA, 900_00);
      const insert = insertAsset(workspaceA, { ...receipt, costCents: 900_00, method, life });
      if (ok) await insert;
      else await expect(insert).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('a new asset is never disposed; disposal fields come all together (with NULL)', async () => {
    const receipt = await insertReceipt(workspaceA, 1500_00);
    await expect(
      run(
        workspaceA,
        `insert into fixed_assets
           (id, workspace_id, receipt_id, receipt_item_id, cost_cents, name, acquired_on, method,
            useful_life_months, category_id, disposed_on, disposal_proceeds_cents, disposal_book_value_cents)
         values (gen_random_uuid(), $1, $2, $3, 150000, 'Notebook', '2026-07-14', 'linear', 36, $4, '2026-08-01', 0, 0)`,
        [workspaceA, receipt.receiptId, receipt.itemId, receipt.categoryId],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const asset = await assetOf(workspaceA);
    await expect(
      update(
        workspaceA,
        asset.id,
        "disposed_on = '2027-01-10', disposal_proceeds_cents = null, disposal_book_value_cents = 0",
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      update(
        workspaceA,
        asset.id,
        'disposed_on = null, disposal_proceeds_cents = 0, disposal_book_value_cents = 0',
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      update(
        workspaceA,
        asset.id,
        "disposed_on = '2026-07-01', disposal_proceeds_cents = 0, disposal_book_value_cents = 0",
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('core, terms and disposal (R-AFA-02, R-AFA-03, R-ZUO-08)', () => {
  it('the core fields never change', async () => {
    const asset = await assetOf(workspaceA);
    await expect(update(workspaceA, asset.id, 'cost_cents = 140000')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(update(workspaceA, asset.id, 'private_share_pct = 10')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    const other = await insertReceipt(workspaceA, 1500_00);
    await expect(
      update(workspaceA, asset.id, 'receipt_item_id = $2, receipt_id = $3', [
        other.itemId,
        other.receiptId,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await update(workspaceA, asset.id, "name = 'Notebook 16 Zoll', note = 'Für Kundentermine'");
  });

  it('R-ZUO-08: the terms change while no booking lies in a locked year', async () => {
    const workspace = await newWorkspace('Werkstatt Terms');
    const asset = await assetOf(workspace, 1500_00, '2026-07-14');
    await book(workspace, asset, '2026-12-31');
    await update(workspace, asset.id, 'useful_life_months = 48');
    await lockYear(workspace, 2026);
    await expect(update(workspace, asset.id, 'useful_life_months = 36')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(update(workspace, asset.id, "acquired_on = '2027-01-02'")).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await update(workspace, asset.id, "name = 'Notebook (Ersatz)'");
  });

  it('R-ZUO-08: nothing is acquired in a locked year', async () => {
    const workspace = await newWorkspace('Werkstatt Lock');
    await lockYear(workspace, 2025);
    const receipt = await insertReceipt(workspace, 1500_00);
    await expect(
      insertAsset(workspace, { ...receipt, costCents: 1500_00, acquiredOn: '2025-12-20' }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const id = await insertAsset(workspace, {
      ...receipt,
      costCents: 1500_00,
      acquiredOn: '2026-01-05',
    });
    await expect(update(workspace, id, "acquired_on = '2025-12-20'")).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });

  it('R-ZUO-08: an asset is not made while a payment of its receipt lies in a locked year', async () => {
    const workspace = await newWorkspace('Werkstatt Zahlung');
    const receipt = await insertReceipt(workspace, 1500_00);
    await pay(workspace, receipt.receiptId, 1500_00, '2025-12-30');
    await lockYear(workspace, 2025);
    await expect(
      insertAsset(workspace, { ...receipt, costCents: 1500_00, acquiredOn: '2026-01-02' }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-AFA-03: a disposal is written once, never into a locked year; then only name and note change', async () => {
    const workspace = await newWorkspace('Werkstatt Abgang');
    const asset = await assetOf(workspace, 1500_00, '2026-07-14');
    await lockYear(workspace, 2026);
    await expect(
      update(
        workspace,
        asset.id,
        "disposed_on = '2026-11-30', disposal_proceeds_cents = 0, disposal_book_value_cents = 0",
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await update(
      workspace,
      asset.id,
      "disposed_on = '2027-03-10', disposal_proceeds_cents = 40000, disposal_book_value_cents = 112500",
    );
    await expect(
      update(workspace, asset.id, 'disposal_proceeds_cents = 50000'),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      update(
        workspace,
        asset.id,
        'disposed_on = null, disposal_proceeds_cents = null, disposal_book_value_cents = null',
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await update(workspace, asset.id, "note = 'Verkauft'");
  });
});

describe('removing and links', () => {
  it('an asset without bookings can be removed; with bookings never', async () => {
    const free = await assetOf(workspaceA);
    await run(workspaceA, 'delete from fixed_assets where id = $1', [free.id]);
    const booked = await assetOf(workspaceA);
    await book(workspaceA, booked, '2026-12-31');
    await expect(
      run(workspaceA, 'delete from fixed_assets where id = $1', [booked.id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-ZUO-08: not removed while a payment of its receipt lies in a locked year', async () => {
    const workspace = await newWorkspace('Werkstatt Entfernen');
    const asset = await assetOf(workspace, 1500_00, '2026-01-10');
    await pay(workspace, asset.receiptId, 1500_00, '2025-12-30');
    await lockYear(workspace, 2025);
    await expect(
      run(workspace, 'delete from fixed_assets where id = $1', [asset.id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('a link names a depreciation of its year and never changes', async () => {
    const asset = await assetOf(workspaceA);
    const allocation = await book(workspaceA, asset, '2026-12-31');
    await expect(
      run(workspaceA, 'update fixed_asset_bookings set tax_year = 2027 where allocation_id = $1', [
        allocation,
      ]),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|42501)$/) as unknown });
    await expect(
      run(workspaceA, 'delete from fixed_asset_bookings where allocation_id = $1', [allocation]),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    // The wrong year, and an allocation that is not a depreciation.
    const other = uuidv7();
    await run(
      workspaceA,
      `insert into allocations (id, workspace_id, target_type, category_id, amount_cents, kind, recognized_on)
       values ($1, $2, 'category', $3, -100, 'depreciation', '2027-12-31')`,
      [other, workspaceA, asset.categoryId],
    );
    await expect(
      run(
        workspaceA,
        `insert into fixed_asset_bookings (id, workspace_id, asset_id, allocation_id, tax_year)
         values (gen_random_uuid(), $1, $2, $3, 2026)`,
        [workspaceA, asset.id, other],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const receipt = await insertReceipt(workspaceA, 20_00);
    const accountId = uuidv7();
    const transactionId = uuidv7();
    const payment = uuidv7();
    await run(
      workspaceA,
      `insert into payment_accounts (id, workspace_id, name, kind) values ($1, $2, 'Konto Link', 'bank')`,
      [accountId, workspaceA],
    );
    await run(
      workspaceA,
      `insert into transactions
         (id, workspace_id, account_id, booking_date, counterparty_name, type, amount_cents, open_cents)
       values ($1, $2, $3, '2026-08-01', 'Rechnerhaus Nord GmbH', 'transfer', -2000, 2000)`,
      [transactionId, workspaceA, accountId],
    );
    await run(
      workspaceA,
      `insert into allocations
         (id, workspace_id, transaction_id, account_id, target_type, receipt_id, amount_cents, kind, recognized_on)
       values ($1, $2, $3, $4, 'receipt', $5, -2000, 'payment', '2026-08-01')`,
      [payment, workspaceA, transactionId, accountId, receipt.receiptId],
    );
    await expect(
      run(
        workspaceA,
        `insert into fixed_asset_bookings (id, workspace_id, asset_id, allocation_id, tax_year)
         values (gen_random_uuid(), $1, $2, $3, 2026)`,
        [workspaceA, asset.id, payment],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('workspaces never mix', async () => {
    const asset = await assetOf(workspaceA);
    const seen = await run(workspaceB, 'select id from fixed_assets where id = $1', [asset.id]);
    expect(seen.rowCount).toBe(0);
    const allocation = uuidv7();
    const categoryB = await insertCategory(workspaceB);
    await run(
      workspaceB,
      `insert into allocations (id, workspace_id, target_type, category_id, amount_cents, kind, recognized_on)
       values ($1, $2, 'category', $3, -100, 'depreciation', '2026-12-31')`,
      [allocation, workspaceB, categoryB],
    );
    await expect(
      run(
        workspaceB,
        `insert into fixed_asset_bookings (id, workspace_id, asset_id, allocation_id, tax_year)
         values (gen_random_uuid(), $1, $2, $3, 2026)`,
        [workspaceB, asset.id, allocation],
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|23503)$/) as unknown });
  });

  it('TRUNCATE is refused', async () => {
    await expect(run(workspaceA, 'truncate fixed_asset_bookings')).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|42501)$/) as unknown,
    });
    await expect(run(workspaceA, 'truncate fixed_assets cascade')).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|42501)$/) as unknown,
    });
  });
});
