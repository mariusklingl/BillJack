// The overview (DSH-01 … DSH-07) against a real PostgreSQL with invented data. The testbed's clock
// stands at 2027-03-05. Income, expenses and profit must be exactly what the EÜR says for the
// same period (R-EUR-01): the overview asks the reports module and calculates nothing itself.
import { dashboardSchema, type Dashboard } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as reports from '../reports/public.ts';
import {
  allocate,
  createCustomer,
  createLine,
  finalizedInvoice,
  finalizedReceipt,
  readJson,
  setUpCompany,
  startDashboardBed,
  type DashboardBed,
} from './testing.ts';

let t: DashboardBed;
let customer: string;

const overview = async (query = '', session = t.sessions.owner): Promise<Dashboard> =>
  dashboardSchema.parse(await readJson(await t.call(query === '' ? '' : `?${query}`, { session })));

const accountCount = (workspace = t.bed.workspaces.a) =>
  t.inA(async (ctx) => {
    const [row] = await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.paymentAccounts);
    return row?.count ?? 0;
  }, workspace);

beforeAll(async () => {
  t = await startDashboardBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpCompany(t, t.bed.workspaces.b);
  customer = await createCustomer(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('access', () => {
  it('needs a session (401)', async () => {
    expect((await t.call('')).status).toBe(401);
  });

  it('rejects an invalid month (400)', async () => {
    const response = await t.call('?month=13', { session: t.sessions.owner });
    expect(response.status).toBe(400);
  });

  it('shows the role "Lesen" everything (it can trigger nothing: there is no write route)', async () => {
    const reader = await overview('', t.sessions.readonly);
    expect(reader.year).toBe(2027);
  });
});

describe('an empty workspace', () => {
  it('shows zeros, no value for months that have not begun, and the guard at 0 %', async () => {
    const board = await overview('', t.sessions.ownerB);
    expect(board).toMatchObject({
      today: '2027-03-05',
      year: 2027,
      month: 3,
      yearFigures: { incomeCents: 0, expenseCents: 0, profitCents: 0 },
      invoices: { openCount: 0, overdueCount: 0, draftCount: 0 },
      completeness: { transactionsWithoutDocument: 0, receiptsWithoutPayment: 0 },
      upcomingRecurring: [],
      upcomingDays: 30,
    });
    expect(board.months.income).toEqual([
      0,
      0,
      0,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
      null,
    ]);
    expect(board.guard).toMatchObject({ level: 'ok', turnoverCents: 0, isFoundingYear: false });
  });

  it('reads only: a GET changes no row (accounts, events)', async () => {
    const events = () =>
      t.inA(async (ctx) => {
        const [row] = await ctx.db
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.outboxEvents);
        return row?.count ?? 0;
      });
    const eventsBefore = await events();
    const before = [await accountCount(), await accountCount(t.bed.workspaces.b)];
    await overview('', t.sessions.ownerB);
    await overview('', t.sessions.owner);
    expect([await accountCount(), await accountCount(t.bed.workspaces.b)]).toEqual(before);
    expect(await events()).toBe(eventsBefore);
  });
});

describe('with bookings', () => {
  beforeAll(async () => {
    // Income: one invoice paid in January, one paid in February.
    const january = await finalizedInvoice(t, customer, 1200_00, '2027-01-10');
    await allocate(t, await createLine(t, { amountCents: 1200_00, bookingDate: '2027-01-15' }), {
      type: 'invoice',
      id: january.id,
    });
    const february = await finalizedInvoice(t, customer, 450_50, '2027-02-01');
    await allocate(t, await createLine(t, { amountCents: 450_50, bookingDate: '2027-02-20' }), {
      type: 'invoice',
      id: february.id,
    });
    // Expense paid in February.
    const supplies = await finalizedReceipt(t, {
      receiptDate: '2027-02-10',
      items: [{ categoryKey: 'office_supplies', amountCents: 69_99 }],
    });
    await allocate(t, await createLine(t, { amountCents: -69_99, bookingDate: '2027-02-12' }), {
      type: 'receipt',
      id: supplies.id,
    });
    // Open: an invoice past its due date, a bank line nobody allocated, a receipt nobody paid.
    await finalizedInvoice(t, customer, 800_00, '2027-02-01');
    await createLine(t, { amountCents: 50_00, bookingDate: '2027-03-01' });
    await finalizedReceipt(t, {
      receiptDate: '2027-03-01',
      dueDate: '2027-03-02',
      items: [{ categoryKey: 'hosting_domains', amountCents: 20_00 }],
    });
  });

  it('R-EUR-01: the figures of the year are the EÜR figures of the year', async () => {
    const board = await overview('year=2027');
    const totals = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027 }));
    expect(board.yearFigures).toEqual({
      incomeCents: totals.incomeCents,
      expenseCents: totals.expenseCents,
      profitCents: totals.profitCents,
    });
    expect(board.yearFigures).toEqual({
      incomeCents: 1650_50,
      expenseCents: 69_99,
      profitCents: 1580_51,
    });
  });

  it('R-EUR-01: every month is what the EÜR says for that month, and they add up to the year', async () => {
    const board = await overview('year=2027');
    for (const month of [1, 2, 3]) {
      const totals = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027, month }));
      expect(board.months.income[month - 1], `income of month ${String(month)}`).toBe(
        totals.incomeCents,
      );
      expect(board.months.expense[month - 1], `expense of month ${String(month)}`).toBe(
        totals.expenseCents,
      );
      expect(board.months.profit[month - 1], `profit of month ${String(month)}`).toBe(
        totals.profitCents,
      );
      const figures = await overview(`year=2027&month=${String(month)}`);
      expect(figures.monthFigures).toEqual({
        incomeCents: totals.incomeCents,
        expenseCents: totals.expenseCents,
        profitCents: totals.profitCents,
      });
    }
    expect(board.months.income.slice(0, 3)).toEqual([1200_00, 450_50, 0]);
    expect(board.months.expense.slice(0, 3)).toEqual([0, 69_99, 0]);
    const sum = (values: (number | null)[]) =>
      values.reduce<number>((total, v) => total + (v ?? 0), 0);
    expect(sum(board.months.income)).toBe(board.yearFigures.incomeCents);
    expect(sum(board.months.expense)).toBe(board.yearFigures.expenseCents);
    expect(sum(board.months.profit)).toBe(board.yearFigures.profitCents);
  });

  it('shows a past year with all twelve months and no month figure unless asked', async () => {
    const board = await overview('year=2026');
    expect(board.month).toBeNull();
    expect(board.monthFigures).toBeNull();
    expect(board.months.income.every((value) => value === 0)).toBe(true);
    const asked = await overview('year=2026&month=12');
    expect(asked.month).toBe(12);
    expect(asked.monthFigures).toEqual({ incomeCents: 0, expenseCents: 0, profitCents: 0 });
  });

  it('DSH-03: counts what is open and what is overdue (invoice of 800 € due on 15 February)', async () => {
    const { invoices } = await overview();
    expect(invoices).toEqual({
      openCount: 1,
      openCents: 800_00,
      overdueCount: 1,
      overdueCents: 800_00,
      draftCount: 0,
    });
  });

  it('DSH-06: counts bank lines without a document and receipts without a payment', async () => {
    const { completeness } = await overview();
    expect(completeness).toEqual({
      transactionsWithoutDocument: 1,
      receiptsWithoutPayment: 1,
      receiptsOpenCents: 20_00,
    });
  });

  it('DSH-05: balances of the real accounts and the latest lines, newest first', async () => {
    const board = await overview();
    expect(board.accounts.items.filter((account) => account.kind === 'bank')).toHaveLength(1);
    expect(board.accounts.items.some((account) => account.kind === 'private')).toBe(false);
    // 1.200,00 + 450,50 − 69,99 + 50,00
    expect(board.accounts.totalCents).toBe(1630_51);
    expect(board.accounts.items.find((account) => account.kind === 'bank')?.balanceCents).toBe(
      1630_51,
    );
    expect(board.recentTransactions.map((line) => line.amountCents)).toEqual([
      50_00, 450_50, -69_99, 1200_00,
    ]);
    expect(board.recentTransactions.map((line) => line.bookingDate)).toEqual([
      '2027-03-01',
      '2027-02-20',
      '2027-02-12',
      '2027-01-15',
    ]);
  });

  it('keeps the workspaces apart', async () => {
    const other = await overview('', t.sessions.ownerB);
    expect(other.yearFigures.incomeCents).toBe(0);
    expect(other.invoices.openCount).toBe(0);
    expect(other.accounts.items.filter((account) => account.kind === 'bank')).toEqual([]);
    expect(other.accounts.totalCents).toBe(0);
    expect(other.recentTransactions).toEqual([]);
  });

  it('R-KU-04: the guard follows the received total turnover and warns at 80 % and 95 %', async () => {
    // 1.650,50 € received so far: far below both limits.
    const low = (await overview()).guard;
    expect(low?.turnoverCents).toBe(1650_50);
    expect(low?.level).toBe('ok');
    expect(low?.gauges.map((gauge) => [gauge.kind, gauge.percent])).toEqual([
      ['next_year', 6],
      ['current_year', 1],
    ]);

    const big = await finalizedInvoice(t, customer, 18_400_00, '2027-03-02');
    await allocate(t, await createLine(t, { amountCents: 18_400_00, bookingDate: '2027-03-03' }), {
      type: 'invoice',
      id: big.id,
    });
    // 20.050,50 € of 25.000 € = 80 %.
    const near80 = (await overview()).guard;
    expect(near80?.turnoverCents).toBe(20_050_50);
    expect(near80?.level).toBe('near_80');
    expect(near80?.gauges[0]).toMatchObject({ kind: 'next_year', percent: 80, level: 'near_80' });
    // Projected from 64 of 365 days the year ends far above the limit – a forecast only.
    expect(near80?.gauges[0]?.projectedLevel).toBe('exceeded');

    const more = await finalizedInvoice(t, customer, 3_800_00, '2027-03-04');
    await allocate(t, await createLine(t, { amountCents: 3_800_00, bookingDate: '2027-03-04' }), {
      type: 'invoice',
      id: more.id,
    });
    // 23.850,50 € = 95,4 %.
    const near95 = (await overview()).guard;
    expect(near95?.level).toBe('near_95');
    expect(near95?.gauges[0]?.percent).toBe(95);
  });
});
