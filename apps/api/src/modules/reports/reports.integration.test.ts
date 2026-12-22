// The EÜR from the allocations (R-EUR-01 … R-EUR-11), the drill-down, the ELSTER help, the
// year-end check and closing a year (R-EUR-07), the snapshots and the public interface for 4.3
// and 4.2b. Real PostgreSQL; invented data only. The testbed's clock stands at 2027-03-05.
import {
  euerEntriesResponseSchema,
  euerReportSchema,
  euerSnapshotListResponseSchema,
  euerSnapshotSchema,
  reportYearAlreadyClosedDetailsSchema,
  reportYearNotClosableDetailsSchema,
  reverseChargeOverviewSchema,
  yearEndCheckSchema,
  type EuerReport,
  type Invoice,
  type Receipt,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { euerSchemaFor, tenDayRule } from '@billjack/domain';
import { and, eq, gte, lte, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../../kernel/index.ts';
import * as reports from './public.ts';
import { closeYear, yearEndCheck } from './service.ts';
import {
  allocate,
  auditOf,
  categoryId,
  createCustomer,
  createLine,
  errorOf,
  eventsOfType,
  finalizedInvoice,
  finalizedReceipt,
  readJson,
  setUpCompany,
  sqlStateOf,
  startReportsBed,
  verifiedSchemaFor,
  type ReportsBed,
} from './testing.ts';

let t: ReportsBed;
let invoiceMarch: Invoice;
let invoiceDecember: Invoice;
let twoItems: Receipt;
let hosting: Receipt;
let openLineId: string;

const euer = async (query: string, session = t.sessions.owner): Promise<EuerReport> =>
  euerReportSchema.parse(await readJson(await t.call('GET', `/euer?${query}`, { session })));

const lineOf = (report: EuerReport, positionKey: string) =>
  report.lines.find((line) => line.positionKey === positionKey);

/** The number of every event of the workspace – a GET must not change it. */
const eventCount = () =>
  t.inA(async (ctx) => {
    const [row] = await ctx.db
      .select({ count: sql<number>`count(*)::int` })
      .from(schema.outboxEvents);
    return row?.count ?? 0;
  });

beforeAll(async () => {
  t = await startReportsBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpCompany(t, t.bed.workspaces.b);
  const customer = await createCustomer(t, t.bed.workspaces.a);

  // Income: an invoice of March paid in March; an invoice of December paid in January (R-EUR-01).
  invoiceMarch = await finalizedInvoice(t, customer, 1000_00, '2026-03-01');
  invoiceDecember = await finalizedInvoice(t, customer, 500_00, '2026-12-15');
  await allocate(t, await createLine(t, { amountCents: 1000_00, bookingDate: '2026-03-10' }), {
    type: 'invoice',
    id: invoiceMarch.id,
  });
  await allocate(t, await createLine(t, { amountCents: 500_00, bookingDate: '2027-01-05' }), {
    type: 'invoice',
    id: invoiceDecember.id,
  });

  // A receipt with two categories, paid in two parts (R-BEL-10).
  twoItems = await finalizedReceipt(t, {
    receiptDate: '2026-05-02',
    items: [
      { categoryKey: 'software_subscriptions', amountCents: 30_01 },
      { categoryKey: 'office_supplies', amountCents: 69_99 },
    ],
  });
  await allocate(t, await createLine(t, { amountCents: -33_33, bookingDate: '2026-05-03' }), {
    type: 'receipt',
    id: twoItems.id,
  });
  await allocate(t, await createLine(t, { amountCents: -66_67, bookingDate: '2026-06-01' }), {
    type: 'receipt',
    id: twoItems.id,
  });

  // A recurring hosting bill for December, due 28.12., paid on 02.01. (R-EUR-06).
  hosting = await finalizedReceipt(t, {
    receiptDate: '2026-12-01',
    dueDate: '2026-12-28',
    isRecurring: true,
    servicePeriod: { start: '2026-12-01', end: '2026-12-31' },
    items: [{ categoryKey: 'hosting_domains', amountCents: 20_00 }],
  });
  const january = await createLine(t, { amountCents: -20_00, bookingDate: '2027-01-02' });
  const moved = tenDayRule({
    paidOn: january.bookingDate,
    isRecurring: true,
    dueDate: '2026-12-28',
    serviceDate: null,
    servicePeriodStart: '2026-12-01',
    servicePeriodEnd: '2026-12-31',
  });
  if (!moved) throw new Error('the ten-day rule applies');
  await allocate(
    t,
    january,
    { type: 'receipt', id: hosting.id },
    { recognizedOn: moved.recognizedOn, reason: moved.reason },
  );

  // Direct bookings: a private withdrawal and other income.
  await allocate(t, await createLine(t, { amountCents: -1000_00, bookingDate: '2026-07-01' }), {
    type: 'category',
    id: await categoryId(t, 'private_withdrawal'),
  });
  await allocate(t, await createLine(t, { amountCents: 200_00, bookingDate: '2026-08-01' }), {
    type: 'category',
    id: await categoryId(t, 'other_income'),
  });

  // A bank line of 2026 nobody allocated yet: it blocks the closing (R-EUR-05).
  openLineId = (await createLine(t, { amountCents: -5_00, bookingDate: '2026-09-01' })).id;
}, 120_000);

afterAll(async () => {
  await t.bed.close();
});

describe('the EÜR of a year (R-EUR-01)', () => {
  it('R-EUR-01 counts by the day of payment: income, expense, profit and Entnahmen', async () => {
    const report = await euer('year=2026');
    expect(report.source).toBe('live');
    expect(report.period).toEqual({ kind: 'year', from: '2026-01-01', to: '2026-12-31' });
    expect(lineOf(report, 'euer.be.ku')?.valueCents).toBe(1200_00);
    // Software 30,01 + hosting 20,00 on the same line; office supplies 69,99.
    expect(lineOf(report, 'euer.ba.edv_laufend')?.valueCents).toBe(50_01);
    expect(lineOf(report, 'euer.ba.arbeitsmittel')?.valueCents).toBe(69_99);
    expect(report.totals).toEqual({
      incomeCents: 1200_00,
      expenseCents: 120_00,
      profitCents: 1080_00,
      withdrawalsCents: 1000_00,
      depositsCents: 0,
    });
    expect(report.totalTurnoverCents).toBe(1000_00);
    expect(report.unallocatedTransactions).toBe(1);
    expect(report.incomeType).toBe('freelance');
    expect(report.lock).toBeNull();
  });

  it('R-EUR-05 an ignored money in is no income – the report names it as a warning', async () => {
    // 2025 holds nothing else: one line of 300,00 € in, set to "ignored" as private money.
    const line = await createLine(t, { amountCents: 300_00, bookingDate: '2025-05-05' });
    await t.inA(async (ctx) => {
      await ctx.db
        .update(schema.transactions)
        .set({ state: 'ignored', ignoreReason: 'private' })
        .where(eq(schema.transactions.id, line.id));
    });
    const report = await euer('year=2025');
    expect(report.totals.incomeCents).toBe(0);
    expect(report.unallocatedTransactions).toBe(0);
    expect(report.ignoredIncome).toEqual({ count: 1, sumCents: 300_00 });
    // Money out that is ignored is no hidden income: it is not counted here.
    expect((await euer('year=2026')).ignoredIncome).toEqual({ count: 0, sumCents: 0 });
  });

  it('a December invoice paid in January counts in January', async () => {
    const report = await euer('year=2027');
    expect(lineOf(report, 'euer.be.ku')?.valueCents).toBe(500_00);
    expect((await euer('year=2026&month=12')).totals.incomeCents).toBe(0);
    expect((await euer('year=2027&month=1')).totals.incomeCents).toBe(500_00);
  });

  it('R-EUR-06 a recurring payment on 02.01., due 28.12., counts in the old year', async () => {
    expect((await euer('year=2026&month=12')).totals.expenseCents).toBe(20_00);
    expect((await euer('year=2027')).totals.expenseCents).toBe(0);
    const entries = euerEntriesResponseSchema.parse(
      await readJson(
        await t.call('GET', `/euer/entries?year=2026&month=12&lineNo=${String(edvLine())}`, {
          session: t.sessions.owner,
        }),
      ),
    );
    expect(entries.items).toEqual([
      expect.objectContaining({ recognizedOn: '2026-12-31', tenDayRule: true, valueCents: 20_00 }),
    ]);
  });

  it('R-BEL-10 a receipt with two categories, paid by a third, is split to the cent', async () => {
    const may = await euer('year=2026&month=5');
    // 33,33 € on 30,01 € + 69,99 €: 10,00 € and 23,33 € (largest remainder).
    expect(lineOf(may, 'euer.ba.edv_laufend')?.valueCents).toBe(10_00);
    expect(lineOf(may, 'euer.ba.arbeitsmittel')?.valueCents).toBe(23_33);
    expect(may.totals.expenseCents).toBe(33_33);
    const quarter = await euer('year=2026&quarter=2');
    expect(quarter.period).toEqual({ kind: 'quarter', from: '2026-04-01', to: '2026-06-30' });
    expect(quarter.totals.expenseCents).toBe(100_00);
  });

  it('every line equals the sum of its drill-down, nothing twice or missing', async () => {
    const report = await euer('year=2026');
    let drilled = 0;
    for (const line of report.lines.filter((l) => l.kind === 'value' && l.valueCents !== 0)) {
      const entries = euerEntriesResponseSchema.parse(
        await readJson(
          await t.call('GET', `/euer/entries?year=2026&lineNo=${String(line.lineNo)}`, {
            session: t.sessions.owner,
          }),
        ),
      );
      const sum = entries.items.reduce((total, entry) => total + entry.valueCents, 0);
      expect(sum).toBe(line.valueCents);
      expect(entries.valueCents).toBe(line.valueCents);
      expect(line.bookingCount).toBe(entries.items.length);
      drilled += entries.items.length;
    }
    expect(drilled).toBeGreaterThan(0);
    const unassigned = euerEntriesResponseSchema.parse(
      await readJson(
        await t.call('GET', '/euer/entries?year=2026&bucket=unassigned', {
          session: t.sessions.owner,
        }),
      ),
    );
    expect(unassigned).toEqual({ lineNo: null, valueCents: 0, nonDeductibleCents: 0, items: [] });

    // The money of every allocation of the year is in the report, explained to the cent.
    const flow = await t.inA(async (ctx) => {
      const [row] = await ctx.db
        .select({ sum: sql<number>`coalesce(sum(${schema.allocations.amountCents}), 0)::int` })
        .from(schema.allocations)
        .where(
          and(
            gte(schema.allocations.recognizedOn, '2026-01-01'),
            lte(schema.allocations.recognizedOn, '2026-12-31'),
          ),
        );
      return row?.sum ?? 0;
    });
    const r = report.reconciliation;
    expect(r.cashFlowCents).toBe(flow);
    expect(r.cashFlowCents + r.nonCashIncomeCents - r.nonCashExpenseCents).toBe(
      r.incomeCents -
        r.expenseCents -
        r.withdrawalFlowCents +
        r.depositFlowCents +
        r.neutralCents +
        r.privateUseCents +
        r.unassignedCents,
    );
  });

  it('the drill-down names document, counterparty and category', async () => {
    const report = await euer('year=2026');
    const income = lineOf(report, 'euer.be.ku');
    const entries = euerEntriesResponseSchema.parse(
      await readJson(
        await t.call('GET', `/euer/entries?year=2026&lineNo=${String(income?.lineNo)}`, {
          session: t.sessions.readonly,
        }),
      ),
    );
    expect(entries.items).toEqual([
      expect.objectContaining({
        origin: 'invoice',
        recognizedOn: '2026-03-10',
        valueCents: 1000_00,
        document: { type: 'invoice', id: invoiceMarch.id, number: invoiceMarch.number },
        counterpartyName: 'Tischlerei Holzwerk GmbH',
      }),
      expect.objectContaining({
        origin: 'direct',
        valueCents: 200_00,
        document: null,
        categoryName: 'Sonstige Einnahmen',
      }),
    ]);
  });

  it('ELSTER help as CSV: rows with a value, comma amounts, formula protection', async () => {
    const response = await t.call('GET', '/euer/csv?year=2026', { session: t.sessions.readonly });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('content-disposition')).toContain('attachment');
    const text = await response.text();
    const rows = text
      .replace(/^\ufeff/u, '')
      .trim()
      .split('\r\n');
    expect(rows[0]).toBe('Zeile;Kennzahl;Bezeichnung;Wert');
    expect(text).toContain(';1200,00');
    // Value lines only (sums are computed by ELSTER); "davon" lines included.
    expect(rows.slice(1).map((row) => row.split(';')[3])).toEqual([
      '1200,00',
      '200,00',
      '50,01',
      '69,99',
      '1000,00',
    ]);
    expect(text).not.toContain('€');
    expect(text).not.toMatch(/;[=+@]/u);
  });

  it('the PDF of an open year is generated, not stored', async () => {
    const before = await t.inA(async (ctx) => {
      const [row] = await ctx.db.select({ count: sql<number>`count(*)::int` }).from(schema.files);
      return row?.count ?? 0;
    });
    const response = await t.call('GET', '/euer/pdf?year=2026', { session: t.sessions.readonly });
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/pdf');
    expect(
      Buffer.from(await response.arrayBuffer())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    const after = await t.inA(async (ctx) => {
      const [row] = await ctx.db.select({ count: sql<number>`count(*)::int` }).from(schema.files);
      return row?.count ?? 0;
    });
    expect(after).toBe(before);
  });

  it('every reading route writes nothing', async () => {
    const before = await eventCount();
    for (const path of [
      '/euer?year=2026',
      '/euer/entries?year=2026&bucket=unassigned',
      '/euer/csv?year=2026',
      '/reverse-charge?year=2026',
      '/year-end/2026',
      '/snapshots',
    ]) {
      expect((await t.call('GET', path, { session: t.sessions.owner })).status).toBe(200);
    }
    expect(await eventCount()).toBe(before);
  });

  it('the § 13b overview by quarter (R-KU-09)', async () => {
    const overview = reverseChargeOverviewSchema.parse(
      await readJson(
        await t.call('GET', '/reverse-charge?year=2026', { session: t.sessions.readonly }),
      ),
    );
    expect(overview).toEqual({ taxYear: 2026, quarters: [], baseCents: 0, taxCents: 0 });
  });
});

describe('access and validation', () => {
  it('needs a session (401), a valid query (400) and sees only its workspace', async () => {
    expect((await t.call('GET', '/euer?year=2026', { session: null })).status).toBe(401);
    for (const query of ['year=abc', 'year=2026&quarter=5', 'year=2026&quarter=1&month=2']) {
      const response = await t.call('GET', `/euer?${query}`, { session: t.sessions.owner });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
    const entries = await t.call('GET', '/euer/entries?year=2026', { session: t.sessions.owner });
    expect(entries.status).toBe(400);
    const other = await euer('year=2026', t.sessions.ownerB);
    expect(other.totals.incomeCents).toBe(0);
    expect(other.lines.every((line) => line.bookingCount === 0)).toBe(true);
  });

  it('closing needs `manage`: member and readonly get 403', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      const response = await t.call('POST', '/year-end/2026/close', {
        session,
        body: { confirmYear: 2026 },
      });
      expect(response.status).toBe(403);
    }
    expect(
      (await t.call('POST', '/year-end/2026/close', { session: null, body: { confirmYear: 2026 } }))
        .status,
    ).toBe(401);
  });

  it('a year without a snapshot has no stored PDF (404)', async () => {
    const response = await t.call('GET', '/snapshots/2025/pdf', { session: t.sessions.owner });
    expect(response.status).toBe(404);
  });
});

describe('the year-end check (RPT-06)', () => {
  it('R-EUR-02 an unverified schema blocks the closing', async () => {
    const check = await t.inA((ctx) => yearEndCheck(ctx, 2026, euerSchemaFor));
    expect(check.items.find((item) => item.code === 'schema_unverified')).toEqual({
      code: 'schema_unverified',
      severity: 'blocker',
      done: false,
      count: 1,
      appliedCount: 0,
    });
    expect(check.closable).toBe(false);
  });

  it('lists blockers and hints, the deadline and the numbers of the year', async () => {
    const check = yearEndCheckSchema.parse(
      await readJson(await t.call('GET', '/year-end/2026', { session: t.sessions.readonly })),
    );
    const byCode = new Map(check.items.map((item) => [item.code, item]));
    expect(check.closable).toBe(false);
    expect(byCode.get('unallocated_transactions')).toMatchObject({
      severity: 'blocker',
      done: false,
      count: 1,
    });
    expect(byCode.get('year_not_over')?.done).toBe(true);
    expect(byCode.get('schema_unverified')?.done).toBe(true);
    expect(byCode.get('drafts')?.done).toBe(true);
    // An unpaid receipt counts in the year it is paid in: worth a look, never a blocker.
    expect(byCode.get('unpaid_bank_receipts')).toMatchObject({ severity: 'hint', done: true });
    expect(byCode.get('inconsistencies')?.done).toBe(true);
    expect(byCode.get('depreciation_pending')).toMatchObject({ severity: 'blocker', done: true });
    // R-EUR-06: the hosting bill was moved; the invoice paid on 05.01. is worth a look.
    expect(byCode.get('year_change_payments')).toEqual({
      code: 'year_change_payments',
      severity: 'hint',
      done: false,
      count: 1,
      appliedCount: 1,
    });
    expect(check.totals.profitCents).toBe(1080_00);
    expect(check.deadline).toEqual({ date: '2027-08-02', moved: true });
    expect(check.lock).toBeNull();
    expect(check.snapshot).toBeNull();
  });

  it('a year that has not ended cannot be closed', async () => {
    const response = await t.call('POST', '/year-end/2027/close', {
      session: t.sessions.owner,
      body: { confirmYear: 2027 },
    });
    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.code).toBe('REPORT_YEAR_NOT_CLOSABLE');
    expect(reportYearNotClosableDetailsSchema.parse(error.details).blockers).toContain(
      'year_not_over',
    );
  });
});

describe('closing a year (RPT-07, R-EUR-07)', () => {
  it('refuses a wrong confirmation (400) and open blockers (409), nothing is locked', async () => {
    const wrong = await t.call('POST', '/year-end/2026/close', {
      session: t.sessions.owner,
      body: { confirmYear: 2025 },
    });
    expect(wrong.status).toBe(400);
    expect(await errorOf(wrong)).toEqual({
      status: 400,
      code: 'VALIDATION_FAILED',
      details: { issues: [{ path: 'confirmYear', message: 'Type the year to be closed' }] },
    });

    const blocked = await t.call('POST', '/year-end/2026/close', {
      session: t.sessions.owner,
      body: { confirmYear: 2026 },
    });
    expect(blocked.status).toBe(409);
    const error = await errorOf(blocked);
    expect(error).toEqual({
      status: 409,
      code: 'REPORT_YEAR_NOT_CLOSABLE',
      details: { blockers: ['unallocated_transactions'] },
    });
    expect(reportYearNotClosableDetailsSchema.parse(error.details)).toBeDefined();
    expect(
      await t.inA((ctx) =>
        ctx.db.select().from(schema.periodLocks).where(eq(schema.periodLocks.taxYear, 2026)),
      ),
    ).toEqual([]);
  });

  it('a failing PDF stops the closing and locks nothing', async () => {
    const line = await t.inA((ctx) =>
      ctx.db.select().from(schema.transactions).where(eq(schema.transactions.id, openLineId)),
    );
    const open = line[0];
    if (!open) throw new Error('line missing');
    await allocate(t, open, { type: 'category', id: await categoryId(t, 'bank_fees') });
    const failing = {
      renderPdf: () => Promise.reject(new Error('renderer broke')),
      schemaFor: verifiedSchemaFor,
    };
    await expect(t.inA((ctx: Ctx) => closeYear(ctx, failing, 2026, 2026))).rejects.toMatchObject({
      code: 'REPORT_PDF_FAILED',
      status: 502,
    });
    expect(
      await t.inA((ctx) =>
        ctx.db.select().from(schema.periodLocks).where(eq(schema.periodLocks.taxYear, 2026)),
      ),
    ).toEqual([]);
  });

  it('two closings at once: one stores the snapshot, the other gets 409', async () => {
    // A hint of another module shows in the check and never prevents closing.
    const unregisterHint = reports.registerYearEndHint({
      name: 'test.hint',
      code: 'bank_coverage',
      count: (_ctx, year) => Promise.resolve(year === 2026 ? 3 : 0),
    });
    const withHint = await t.inA((ctx) => yearEndCheck(ctx, 2026, verifiedSchemaFor));
    expect(withHint.items.find((entry) => entry.code === 'bank_coverage')).toEqual({
      code: 'bank_coverage',
      severity: 'hint',
      done: false,
      count: 3,
      appliedCount: 0,
    });
    expect(withHint.closable).toBe(true);
    expect(() =>
      reports.registerYearEndHint({
        name: 'test.hint',
        code: 'bank_coverage',
        count: () => Promise.resolve(0),
      }),
    ).toThrow();
    const close = () =>
      t.call('POST', '/year-end/2026/close', {
        session: t.sessions.owner,
        body: { confirmYear: 2026 },
      });
    const responses = await Promise.all([close(), close()]);
    unregisterHint();
    const statuses = responses.map((response) => response.status).toSorted();
    expect(statuses).toEqual([201, 409]);
    const created = responses.find((response) => response.status === 201);
    const refused = responses.find((response) => response.status === 409);
    if (!created || !refused) throw new Error('unexpected');
    const snapshot = euerSnapshotSchema.parse(await created.json());
    const error = await errorOf(refused);
    expect(error).toEqual({
      status: 409,
      code: 'REPORT_YEAR_ALREADY_CLOSED',
      details: { taxYear: 2026 },
    });
    expect(reportYearAlreadyClosedDetailsSchema.parse(error.details)).toEqual({ taxYear: 2026 });

    expect(snapshot.taxYear).toBe(2026);
    expect(snapshot.pdf.mime).toBe('application/pdf');
    expect(snapshot.totals).toEqual({
      incomeCents: 1200_00,
      expenseCents: 125_00,
      profitCents: 1075_00,
      withdrawalsCents: 1000_00,
      depositsCents: 0,
    });

    // Event and audit entry.
    const events = await eventsOfType(t, 'report.year_closed');
    expect(events.map((event) => event.payload)).toEqual([
      {
        snapshotId: snapshot.id,
        taxYear: 2026,
        incomeCents: 1200_00,
        expenseCents: 125_00,
        profitCents: 1075_00,
      },
    ]);
    expect((await auditOf(t, 'euer_snapshot', snapshot.id)).length).toBe(1);
    expect((await eventsOfType(t, 'allocation.year_locked')).length).toBe(1);

    // The year is served from the snapshot; the hash covers its values.
    const report = await euer('year=2026');
    expect(report.source).toBe('snapshot');
    expect(report.lock).not.toBeNull();
    expect(report.totals.profitCents).toBe(1075_00);
    const list = euerSnapshotListResponseSchema.parse(
      await readJson(await t.call('GET', '/snapshots', { session: t.sessions.readonly })),
    );
    expect(list.items.map((item) => item.id)).toEqual([snapshot.id]);
    const pdf = await t.call('GET', '/snapshots/2026/pdf', { session: t.sessions.readonly });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(Buffer.from(await pdf.arrayBuffer()).length).toBe(snapshot.pdf.sizeBytes);

    // The drill-down of a closed year comes from the snapshot too.
    const entries = euerEntriesResponseSchema.parse(
      await readJson(
        await t.call('GET', `/euer/entries?year=2026&lineNo=${String(edvLine())}`, {
          session: t.sessions.owner,
        }),
      ),
    );
    expect(entries.valueCents).toBe(50_01);

    const check = yearEndCheckSchema.parse(
      await readJson(await t.call('GET', '/year-end/2026', { session: t.sessions.owner })),
    );
    expect(check.closable).toBe(false);
    expect(check.snapshot?.id).toBe(snapshot.id);
  });

  it('R-ZUO-08 a closed year takes no allocation any more (BJ001)', async () => {
    const line = await createLine(t, { amountCents: -1_00, bookingDate: '2026-11-30' });
    let state: string | undefined;
    try {
      await allocate(t, line, { type: 'category', id: await categoryId(t, 'bank_fees') });
    } catch (error) {
      state = sqlStateOf(error);
    }
    expect(state).toBe('BJ001');
  });

  it('a second closing later is refused with 409', async () => {
    const response = await t.call('POST', '/year-end/2026/close', {
      session: t.sessions.owner,
      body: { confirmYear: 2026 },
    });
    expect(await errorOf(response)).toEqual({
      status: 409,
      code: 'REPORT_YEAR_ALREADY_CLOSED',
      details: { taxYear: 2026 },
    });
  });
});

describe('the public interface (4.3 dashboard, 4.2b fixed assets)', () => {
  it('profit, § 19 turnover of this and last year, the summary and the deadline', async () => {
    expect(await t.inA((ctx) => reports.profitOfYear(ctx, 2026))).toBe(1075_00);
    expect(await t.inA((ctx) => reports.turnoverOfYears(ctx, 2027))).toEqual({
      currentCents: 500_00,
      previousCents: 1000_00,
    });
    expect(await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027, month: 1 }))).toMatchObject({
      incomeCents: 500_00,
    });
    const summary = await t.inA((ctx) => reports.yearEndSummary(ctx, 2026));
    expect(summary).toMatchObject({ taxYear: 2026, closed: true, closable: false });
    expect(reports.filingDeadline(2025)).toEqual({ date: '2026-07-31', moved: false });
  });

  it('R-AFA-02 a registered non-cash source reaches its line; without it the line is 0', async () => {
    const before = await euer('year=2027');
    expect(lineOf(before, 'euer.ba.afa_beweglich')?.valueCents ?? 0).toBe(0);
    const unregister = reports.registerNonCashSource({
      name: 'test.depreciation',
      bookings: (_ctx, period) =>
        Promise.resolve(
          period.from <= '2027-02-28' && period.to >= '2027-02-28'
            ? [
                {
                  id: uuidv7(),
                  recognizedOn: '2027-02-28',
                  positionKey: 'euer.ba.afa_beweglich',
                  amountCents: -100_00,
                  categoryId: null,
                },
              ]
            : [],
        ),
    });
    try {
      const report = await euer('year=2027');
      expect(lineOf(report, 'euer.ba.afa_beweglich')?.valueCents).toBe(100_00);
      expect(report.totals.expenseCents).toBe(100_00);
      expect(() =>
        reports.registerNonCashSource({
          name: 'test.depreciation',
          bookings: () => Promise.resolve([]),
        }),
      ).toThrow();
    } finally {
      unregister();
    }
    expect((await euer('year=2027')).totals.expenseCents).toBe(0);
  });

  it('R-AFA-02 a source with bookings still to make blocks closing its year', async () => {
    const unregister = reports.registerNonCashSource({
      name: 'test.pending',
      bookings: () => Promise.resolve([]),
      pendingCount: (_ctx, year) => Promise.resolve(year === 2027 ? 2 : 0),
    });
    try {
      const check = yearEndCheckSchema.parse(
        await readJson(await t.call('GET', '/year-end/2027', { session: t.sessions.owner })),
      );
      expect(check.items.find((entry) => entry.code === 'depreciation_pending')).toEqual({
        code: 'depreciation_pending',
        severity: 'blocker',
        done: false,
        count: 2,
        appliedCount: 0,
      });
      expect(check.closable).toBe(false);
    } finally {
      unregister();
    }
  });

  it('the PDF of the snapshot is the stored one', async () => {
    const response = await t.call('GET', '/euer/pdf?year=2026', { session: t.sessions.owner });
    expect(response.status).toBe(200);
    const bytes = Buffer.from(await response.arrayBuffer());
    const stored = Buffer.from(
      await (
        await t.call('GET', '/snapshots/2026/pdf', { session: t.sessions.owner })
      ).arrayBuffer(),
    );
    expect(bytes.equals(stored)).toBe(true);
  });
});

function edvLine(): number {
  const line = euerSchemaFor(2026).schema.lines.find(
    (candidate) => candidate.positionKey === 'euer.ba.edv_laufend',
  );
  if (!line) throw new Error('no line');
  return line.lineNo;
}
