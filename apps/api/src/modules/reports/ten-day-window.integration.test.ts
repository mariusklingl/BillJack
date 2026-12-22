// A year closes after the window of the ten-day rule (R-EUR-06, R-EUR-07, R-ZUO-08). The window
// runs from 22.12. to 10.01. (§ 11 Abs. 2 Satz 2 EStG);
// a recurring December fee paid and due on 05.01.2027 belongs to 2026. Closing 2026 before
// 11.01.2027 would lock the year against it. Real PostgreSQL; invented data only.
import { tenDayRule } from '@billjack/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as reports from './public.ts';
import { yearEndCheck } from './service.ts';
import {
  allocate,
  createLine,
  errorOf,
  finalizedReceipt,
  readJson,
  setUpCompany,
  startReportsBed,
  verifiedSchemaFor,
  type ReportsBed,
} from './testing.ts';

let t: ReportsBed;

beforeAll(async () => {
  t = await startReportsBed();
  await setUpCompany(t, t.bed.workspaces.a);
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('closing 2026 around the window of the ten-day rule', () => {
  it('R-EUR-06/R-EUR-07: on 02.01.2027 the check has the window as an open blocker', async () => {
    t.bed.clock.set('2027-01-02T09:30:00.000Z');
    const check = await t.inA((ctx) => yearEndCheck(ctx, 2026, verifiedSchemaFor));
    expect(check.items.find((item) => item.code === 'year_not_over')?.done).toBe(true);
    expect(check.items.find((item) => item.code === 'ten_day_window_open')).toEqual({
      code: 'ten_day_window_open',
      severity: 'blocker',
      done: false,
      count: 1,
      appliedCount: 0,
    });
    expect(check.closable).toBe(false);
  });

  it('R-EUR-06: on 10.01.2027 – the last day of the window – closing is refused (409)', async () => {
    t.bed.clock.set('2027-01-10T21:00:00.000Z');
    const response = await t.call('POST', '/year-end/2026/close', {
      session: t.sessions.owner,
      body: { confirmYear: 2026 },
    });
    expect(await errorOf(response)).toEqual({
      status: 409,
      code: 'REPORT_YEAR_NOT_CLOSABLE',
      details: { blockers: ['ten_day_window_open'] },
    });
  });

  it('R-EUR-06: the December fee paid on 05.01.2027 still goes into 2026 while the year is open', async () => {
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2026-12-28',
      dueDate: '2027-01-05',
      isRecurring: true,
      servicePeriod: { start: '2026-12-01', end: '2026-12-31' },
      items: [{ categoryKey: 'phone_internet', amountCents: 39_90 }],
    });
    const line = await createLine(t, { amountCents: -39_90, bookingDate: '2027-01-05' });
    const moved = tenDayRule({
      paidOn: line.bookingDate,
      isRecurring: true,
      dueDate: '2027-01-05',
      serviceDate: null,
      servicePeriodStart: '2026-12-01',
      servicePeriodEnd: '2026-12-31',
    });
    expect(moved?.recognizedOn).toBe('2026-12-31');
    const before = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2026 }));
    // The year is open: the database takes the allocation dated into 2026 (closed, it would not).
    await allocate(
      t,
      line,
      { type: 'receipt', id: receipt.id },
      { recognizedOn: moved?.recognizedOn ?? '', reason: moved?.reason ?? '' },
    );
    const after = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2026 }));
    expect(after.expenseCents - before.expenseCents).toBe(39_90);
  });

  it('R-EUR-07: from 11.01.2027 the window is done and the year closes', async () => {
    t.bed.clock.set('2027-01-11T08:00:00.000Z');
    const check = await t.inA((ctx) => yearEndCheck(ctx, 2026, verifiedSchemaFor));
    expect(check.items.find((item) => item.code === 'ten_day_window_open')?.done).toBe(true);
    expect(check.closable).toBe(true);
    await readJson(
      await t.call('POST', '/year-end/2026/close', {
        session: t.sessions.owner,
        body: { confirmYear: 2026 },
      }),
      201,
    );
  });
});
