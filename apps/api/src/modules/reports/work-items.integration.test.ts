// What reports put on the worklist "Zu erledigen" (PLT-05, RPT-06, R-FRIST-01) and the monthly
// totals for the overview (DSH-02). Real PostgreSQL, invented data; the clock is set per test.
import { workItemSchema } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as reports from './public.ts';
import {
  allocate,
  createCustomer,
  createLine,
  finalizedInvoice,
  finalizedReceipt,
  setUpCompany,
  startReportsBed,
  type ReportsBed,
} from './testing.ts';
import { yearEndItemSource } from './work-items.ts';

let t: ReportsBed;
let customer: string;

const load = () => t.inA((ctx) => yearEndItemSource.load(ctx));
const setClock = (day: string) => {
  t.bed.clock.set(`${day}T09:30:00.000Z`);
};

beforeAll(async () => {
  t = await startReportsBed();
  await setUpCompany(t, t.bed.workspaces.a);
  customer = await createCustomer(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('reports.year_end', () => {
  it('has no entry in a workspace without bookings', async () => {
    expect(await load()).toEqual([]);
  });

  it('PLT-05: the year that ended and is not closed is an entry with the filing day', async () => {
    const invoice = await finalizedInvoice(t, customer, 600_00, '2026-11-02');
    await allocate(t, await createLine(t, { amountCents: 600_00, bookingDate: '2026-11-20' }), {
      type: 'invoice',
      id: invoice.id,
    });
    const deadline = reports.filingDeadline(2026);
    const [item] = await load();
    expect(workItemSchema.parse(item)).toMatchObject({
      key: 'reports.year_end:2026',
      kind: 'year_end_open',
      severity: 'info',
      title: 'Der Jahresabschluss 2026 steht noch aus',
      href: '/reports/year-end',
      dueDate: deadline.date,
    });
    expect(item?.detail).toBe('Frist ohne Steuerberatung für die Anlage EÜR: 02.08.2027');
  });

  it('R-FRIST-01: gets louder as the filing day comes: warning within 60 days, urgent at the day', async () => {
    const { date } = reports.filingDeadline(2026);
    const before = (days: number) => {
      const day = new Date(`${date}T00:00:00Z`);
      day.setUTCDate(day.getUTCDate() - days);
      return day.toISOString().slice(0, 10);
    };
    setClock(before(61));
    expect((await load())[0]?.severity).toBe('info');
    setClock(before(60));
    expect((await load())[0]?.severity).toBe('warning');
    setClock(date);
    expect((await load())[0]?.severity).toBe('urgent');
    setClock(before(-3));
    const [late] = await load();
    expect(late?.severity).toBe('urgent');
    expect(late?.detail).toContain('war der');
    setClock('2027-03-05');
  });

  it('PLT-05: in December the running year gets a reminder too', async () => {
    setClock('2027-11-30');
    expect((await load()).map((item) => item.key)).not.toContain('reports.year_end:2027');
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2027-02-10',
      items: [{ categoryKey: 'office_supplies', amountCents: 40_00 }],
    });
    await allocate(t, await createLine(t, { amountCents: -40_00, bookingDate: '2027-02-12' }), {
      type: 'receipt',
      id: receipt.id,
    });
    expect((await load()).map((item) => item.key)).not.toContain('reports.year_end:2027');
    setClock('2027-12-10');
    const item = (await load()).find((entry) => entry.key === 'reports.year_end:2027');
    expect(item).toMatchObject({ kind: 'year_end_coming', severity: 'info' });
    setClock('2027-03-05');
  });

  it('R-FRIST-01: after closing, the filing stays an entry until its day (without a tax adviser)', async () => {
    setClock('2027-03-05');
    const closed = await t.call('POST', '/year-end/2026/close', {
      session: t.sessions.owner,
      body: { confirmYear: 2026 },
    });
    expect(closed.status).toBe(201);
    const keys = (await load()).map((entry) => entry.key);
    expect(keys).not.toContain('reports.year_end:2026');
    const filing = (await load()).find((entry) => entry.key === 'reports.filing:2026');
    expect(workItemSchema.parse(filing)).toMatchObject({
      kind: 'euer_filing_due',
      severity: 'info',
      title: 'Anlage EÜR 2026 abgeben',
      href: '/reports/elster',
      dueDate: '2027-08-02',
    });
    expect(filing?.detail).toContain('Frist ohne Steuerberatung: 02.08.2027');
    setClock('2027-08-02');
    expect((await load()).find((entry) => entry.key === 'reports.filing:2026')?.severity).toBe(
      'urgent',
    );
    setClock('2027-08-03');
    expect((await load()).map((entry) => entry.key)).not.toContain('reports.filing:2026');
    setClock('2027-03-05');
  });

  it('keeps the workspaces apart', async () => {
    expect(await t.inA((ctx) => yearEndItemSource.load(ctx), t.bed.workspaces.b)).toEqual([]);
  });
});

describe('monthlyTotals (public.ts)', () => {
  it('DSH-02: every month equals the EÜR of that month and the months add up to the year', async () => {
    setClock('2027-03-05');
    const months = await t.inA((ctx) => reports.monthlyTotals(ctx, 2027));
    expect(months).toHaveLength(12);
    for (const month of [1, 2, 3, 12]) {
      const totals = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027, month }));
      expect(months[month - 1], `month ${String(month)}`).toEqual(totals);
    }
    const year = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027 }));
    expect(months.reduce((sum, m) => sum + m.expenseCents, 0)).toBe(year.expenseCents);
    expect(months[1]?.expenseCents).toBe(40_00);
    // The year before: 600 € income in November.
    const last = await t.inA((ctx) => reports.monthlyTotals(ctx, 2026));
    expect(last[10]?.incomeCents).toBe(600_00);
    expect(last.reduce((sum, m) => sum + m.incomeCents, 0)).toBe(600_00);
  });
});
