// Acceptance of the tax reserve – tax reserve and prepayments against a real PostgreSQL with invented
// data. The testbed's clock stands at 2027-03-05. The target is the user's rate times the profit
// the EÜR reports (R-RES-01) – the module computes no tax and no profit of its own; what was paid
// comes from the category "Einkommensteuer / Vorauszahlung (privat)", which does not change the
// profit; prepayment dates follow R-FRIST-02. Settings and notices are only ever appended.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  taxPrepaymentNoticeListSchema,
  taxPrepaymentNoticeSchema,
  taxReserveOverviewSchema,
  taxReserveSettingsSchema,
  type TaxReserveOverview,
} from '@billjack/contracts';
import { MIGRATIONS_FOLDER, schema } from '@billjack/db';
import { asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import * as reports from '../reports/public.ts';
import { getStartCategory } from '../categories/public.ts';
import { taxReserveOverview } from './public.ts';
import { PREPAYMENT_CATEGORY_KEY } from './service.ts';
import {
  bookOnCategory,
  readJson,
  startReserveBed,
  type CallOptions,
  type ReserveBed,
} from './testing.ts';
import { prepaymentItems } from './work-items.ts';

let t: ReserveBed;

const json = async <T>(response: Response, status = 200): Promise<T> =>
  readJson<T>(response, status);

const put = (body: unknown, session = t.sessions.owner) =>
  t.call('/settings', { method: 'PUT', session, body });

const post = (body: unknown, session = t.sessions.owner) =>
  t.call('/notices', { method: 'POST', session, body });

const notice = (taxYear: number, quarterCents: number, extra: Record<string, unknown> = {}) => ({
  taxYear,
  q1Cents: quarterCents,
  q2Cents: quarterCents,
  q3Cents: quarterCents,
  q4Cents: quarterCents,
  noticeDate: null,
  ...extra,
});

const overview = async (session = t.sessions.owner): Promise<TaxReserveOverview> =>
  taxReserveOverviewSchema.parse(await json(await t.call('', { session })));

const enabled = (value: TaxReserveOverview) => {
  if (!value.enabled) throw new Error('the reserve is off');
  return value;
};

const auditEntries = async (action: string) => {
  await t.bed.settle();
  return t.inA((ctx) =>
    ctx.db
      .select()
      .from(schema.auditLog)
      .where(eq(schema.auditLog.action, action))
      .orderBy(asc(schema.auditLog.seq)),
  );
};

const count = (table: 'tax_reserve_settings' | 'tax_prepayment_notices' | 'categories') =>
  t.inA(async (ctx) => {
    const result = await ctx.db.execute<{ n: number }>(
      sql`select count(*)::int as n from ${sql.identifier(table)}`,
    );
    return result.rows[0]?.n ?? 0;
  });

const errorOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string; details?: unknown } }).error;

beforeAll(async () => {
  t = await startReserveBed();
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

beforeEach(() => {
  t.bed.clock.set('2027-03-05T09:30:00.000Z');
});

describe('access', () => {
  it('needs a session on every route (401)', async () => {
    const attempts: [string, CallOptions][] = [
      ['', {}],
      ['/settings', {}],
      ['/settings', { method: 'PUT', body: { enabled: true, rateBp: 3000 } }],
      ['/notices', {}],
      ['/notices', { method: 'POST', body: notice(2027, 120_000) }],
    ];
    for (const [route, options] of attempts) {
      expect((await t.call(route, { ...options, session: null })).status, route).toBe(401);
    }
  });

  it('lets the roles "Mitglied" and "Lesen" read but not change (403)', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      expect((await t.call('', { session })).status).toBe(200);
      expect((await t.call('/settings', { session })).status).toBe(200);
      expect((await t.call('/notices', { session })).status).toBe(200);
      expect((await put({ enabled: true, rateBp: 3000 }, session)).status).toBe(403);
      expect((await post(notice(2027, 120_000), session)).status).toBe(403);
    }
    expect(await count('tax_reserve_settings')).toBe(0);
    expect(await count('tax_prepayment_notices')).toBe(0);
  });

  it('refuses a rate that is missing for switching on, or outside 0–100 % (400)', async () => {
    for (const body of [
      { enabled: true, rateBp: null },
      { enabled: true, rateBp: 10_001 },
      { enabled: true, rateBp: -1 },
      { enabled: true, rateBp: 30.5 },
      { enabled: 'yes', rateBp: 3000 },
    ]) {
      const response = await put(body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
    const missing = await errorOf(await put({ enabled: true, rateBp: null }));
    expect(missing.details).toEqual({
      issues: [{ path: 'rateBp', message: 'A rate is required to switch the reserve on' }],
    });
  });

  it('refuses a notice with a wrong year or amount (400)', async () => {
    for (const body of [
      notice(2019, 1000),
      notice(2101, 1000),
      notice(2027, -1),
      notice(2027, 1.5),
      notice(2027, 1_000_000_001),
      { taxYear: 2027, q1Cents: 1000 },
      { taxYear: 2027, q1Cents: 1000, q2Cents: 1000, q3Cents: 1000, q4Cents: 1000 },
      notice(2027, 1000, { noticeDate: '14.02.2027' }),
    ]) {
      expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await t.call('/notices?year=1999', { session: t.sessions.owner })).status).toBe(400);
  });
});

describe('settings', () => {
  it('R-RES-01: start off, without a rate, and the card has nothing to show', async () => {
    expect(
      taxReserveSettingsSchema.parse(
        await json(await t.call('/settings', { session: t.sessions.owner })),
      ),
    ).toEqual({
      enabled: false,
      rateBp: null,
      validFrom: null,
      history: [],
    });
    expect(await overview()).toEqual({ enabled: false, year: 2027 });
  });

  it('R-RES-01: switching on appends a row from today, with an event and an audit entry', async () => {
    const saved = taxReserveSettingsSchema.parse(
      await json(await put({ enabled: true, rateBp: 3000 })),
    );
    expect(saved).toMatchObject({ enabled: true, rateBp: 3000, validFrom: '2027-03-05' });
    expect(saved.history).toHaveLength(1);
    const [entry] = await auditEntries('tax_reserve.settings_changed');
    expect(entry).toMatchObject({
      entityType: 'tax_reserve_setting',
      entityId: saved.history[0]?.id,
      summary: 'Steuer-Rücklage eingeschaltet, Satz 30,00 %',
    });
  });

  it('saving what applies already appends nothing', async () => {
    await json(await put({ enabled: true, rateBp: 3000 }));
    expect(await count('tax_reserve_settings')).toBe(1);
    expect(await auditEntries('tax_reserve.settings_changed')).toHaveLength(1);
  });

  it('a new rate is a new row; the earlier ones stay as history, newest first', async () => {
    t.bed.clock.set('2027-03-06T08:00:00.000Z');
    const saved = taxReserveSettingsSchema.parse(
      await json(await put({ enabled: true, rateBp: 3250 })),
    );
    expect(saved.rateBp).toBe(3250);
    expect(saved.history.map((row) => [row.rateBp, row.validFrom])).toEqual([
      [3250, '2027-03-06'],
      [3000, '2027-03-05'],
    ]);
  });

  it('is append-only: the database refuses to change or delete a row of the app', async () => {
    await expect(
      t.inA((ctx) => ctx.db.update(schema.taxReserveSettings).set({ rateBp: 1 })),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(t.inA((ctx) => ctx.db.delete(schema.taxReserveSettings))).rejects.toMatchObject({
      cause: { code: '42501' },
    });
  });

  it('belongs to its workspace: B stays off and sees no history', async () => {
    const other = taxReserveSettingsSchema.parse(
      await json(await t.call('/settings', { session: t.sessions.ownerB })),
    );
    expect(other).toEqual({ enabled: false, rateBp: null, validFrom: null, history: [] });
    expect(await overview(t.sessions.ownerB)).toEqual({ enabled: false, year: 2027 });
  });
});

describe('R-RES-01: the figures of the card', () => {
  beforeAll(async () => {
    t.bed.clock.set('2027-03-06T08:00:00.000Z');
    await json(await put({ enabled: true, rateBp: 3000 }));
  });

  it('R-RES-01: target = rate × the profit of the EÜR, the same figure as there', async () => {
    await bookOnCategory(t, {
      amountCents: 4_000_000,
      bookingDate: '2027-01-20',
      categoryKey: 'other_income',
    });
    await bookOnCategory(t, {
      amountCents: -123_455,
      bookingDate: '2027-02-03',
      categoryKey: 'other_expenses',
    });
    const profit = await t.inA((ctx) => reports.profitOfYear(ctx, 2027));
    expect(profit).toBe(3_876_545);
    const card = enabled(await overview());
    expect(card).toMatchObject({
      year: 2027,
      today: '2027-03-05',
      rateBp: 3000,
      profitCents: profit,
      // 38.765,45 € × 30 % = 11.629,635 € → 11.629,64 €
      targetCents: 1_162_964,
      paidCents: 0,
      openCents: 1_162_964,
      overpaidCents: 0,
      prepayments: null,
    });
  });

  it('R-RES-01: what is booked on the prepayment category is paid and leaves the profit alone', async () => {
    const before = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027 }));
    await bookOnCategory(t, {
      amountCents: -300_000,
      bookingDate: '2027-03-01',
      categoryKey: PREPAYMENT_CATEGORY_KEY,
    });
    const after = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027 }));
    expect(after.profitCents).toBe(before.profitCents);
    expect(after.incomeCents).toBe(before.incomeCents);
    expect(after.expenseCents).toBe(before.expenseCents);
    expect(after.withdrawalsCents).toBe(before.withdrawalsCents + 300_000);
    const card = enabled(await overview());
    expect(card).toMatchObject({ paidCents: 300_000, openCents: 862_964, overpaidCents: 0 });
    expect(card.categoryId).not.toBeNull();
  });

  it('R-RES-01: payments of another year do not count', async () => {
    await bookOnCategory(t, {
      amountCents: -50_000,
      bookingDate: '2026-12-10',
      categoryKey: PREPAYMENT_CATEGORY_KEY,
    });
    expect(enabled(await overview()).paidCents).toBe(300_000);
  });

  it('shows the bank balance and, for information, § 13b of the running quarter', async () => {
    const card = enabled(await overview());
    // 40.000,00 − 1.234,55 − 3.000,00 − 500,00 on the one bank account, no import yet.
    expect(card.bankBalance).toEqual({
      totalCents: 3_526_545,
      accountCount: 1,
      lastImportAt: null,
    });
    expect(card.reverseCharge).toEqual({ period: '2027-Q1', taxCents: 0 });
  });

  it('is the same through public.ts', async () => {
    expect(await t.inA((ctx) => taxReserveOverview(ctx))).toEqual(await overview());
  });

  it('reads only: a GET writes no row', async () => {
    const before = [
      await count('tax_reserve_settings'),
      await count('tax_prepayment_notices'),
      await count('categories'),
    ];
    await overview();
    await t.call('/settings', { session: t.sessions.owner });
    await t.call('/notices', { session: t.sessions.owner });
    expect([
      await count('tax_reserve_settings'),
      await count('tax_prepayment_notices'),
      await count('categories'),
    ]).toEqual(before);
  });

  it('R-RES-01: a payment beyond the target shows as overpaid, open stays 0', async () => {
    await bookOnCategory(t, {
      amountCents: -1_000_000,
      bookingDate: '2027-03-02',
      categoryKey: PREPAYMENT_CATEGORY_KEY,
    });
    expect(enabled(await overview())).toMatchObject({
      paidCents: 1_300_000,
      openCents: 0,
      overpaidCents: 137_036,
    });
  });
});

describe('R-FRIST-02: notices', () => {
  it('a notice is appended with an event and an audit entry and applies at once', async () => {
    const created = taxPrepaymentNoticeSchema.parse(
      await json(await post(notice(2028, 90_000, { noticeDate: '2027-02-14' })), 201),
    );
    expect(created).toMatchObject({
      taxYear: 2028,
      totalCents: 360_000,
      noticeDate: '2027-02-14',
      current: true,
    });
    const [entry] = (await auditEntries('tax_reserve.notice_recorded')).filter(
      (row) => row.entityId === created.id,
    );
    expect(entry).toMatchObject({
      entityType: 'tax_prepayment_notice',
      summary: 'Vorauszahlungen 2028 laut Bescheid erfasst',
    });
  });

  it('a changed notice is a new one; the newest of a year applies', async () => {
    await json(await post(notice(2028, 100_000)), 201);
    const { items } = taxPrepaymentNoticeListSchema.parse(
      await json(await t.call('/notices?year=2028', { session: t.sessions.owner })),
    );
    expect(items.map((item) => [item.q1Cents, item.current])).toEqual([
      [100_000, true],
      [90_000, false],
    ]);
  });

  it('two notices entered at the same time are both kept', async () => {
    const before = await count('tax_prepayment_notices');
    const responses = await Promise.all([post(notice(2029, 1000)), post(notice(2029, 2000))]);
    expect(responses.map((response) => response.status)).toEqual([201, 201]);
    expect(await count('tax_prepayment_notices')).toBe(before + 2);
    const { items } = taxPrepaymentNoticeListSchema.parse(
      await json(await t.call('/notices?year=2029', { session: t.sessions.owner })),
    );
    expect(items.filter((item) => item.current)).toHaveLength(1);
  });

  it('is append-only: the database refuses to change or delete a notice of the app', async () => {
    await expect(
      t.inA((ctx) => ctx.db.update(schema.taxPrepaymentNotices).set({ q1Cents: 0 })),
    ).rejects.toMatchObject({ cause: { code: '42501' } });
    await expect(t.inA((ctx) => ctx.db.delete(schema.taxPrepaymentNotices))).rejects.toMatchObject({
      cause: { code: '42501' },
    });
  });

  it('belongs to its workspace', async () => {
    const { items } = taxPrepaymentNoticeListSchema.parse(
      await json(await t.call('/notices', { session: t.sessions.ownerB })),
    );
    expect(items).toEqual([]);
  });
});

describe('R-FRIST-02: prepayments on the card and the worklist', () => {
  const items = () => t.inA((ctx) => prepaymentItems(ctx));

  it('without a notice of the running year: no dates, no entries', async () => {
    expect(enabled(await overview()).prepayments).toBeNull();
    expect(await items()).toEqual([]);
  });

  it('R-FRIST-02: the card shows the four dates; paid from the sum of the year', async () => {
    await json(await post(notice(2027, 450_000)), 201);
    const card = enabled(await overview());
    // Paid in 2027 so far: 3.000 + 10.000 € = 13.000 € → Q1 and Q2 (9.000 €) are paid.
    expect(card.prepayments?.quarters).toEqual([
      {
        quarter: 1,
        nominalDate: '2027-03-10',
        dueDate: '2027-03-10',
        amountCents: 450_000,
        cumulativeCents: 450_000,
        paid: true,
      },
      {
        quarter: 2,
        nominalDate: '2027-06-10',
        dueDate: '2027-06-10',
        amountCents: 450_000,
        cumulativeCents: 900_000,
        paid: true,
      },
      {
        quarter: 3,
        nominalDate: '2027-09-10',
        dueDate: '2027-09-10',
        amountCents: 450_000,
        cumulativeCents: 1_350_000,
        paid: false,
      },
      {
        quarter: 4,
        nominalDate: '2027-12-10',
        dueDate: '2027-12-10',
        amountCents: 450_000,
        cumulativeCents: 1_800_000,
        paid: false,
      },
    ]);
    expect(card.prepayments?.totalCents).toBe(1_800_000);
  });

  it('R-FRIST-02: an entry appears 14 days before an unpaid date and goes with the payment', async () => {
    const changed = await json(await post(notice(2027, 1_400_000)), 201);
    expect(changed).toMatchObject({ current: true });
    // 13.000 € paid < 14.000 € of Q1.
    expect(await items()).toEqual([
      {
        key: 'tax-reserve.prepayments:2027-Q1',
        kind: 'tax_prepayment_due',
        severity: 'info',
        title:
          'Einkommensteuer-Vorauszahlung Q1 fällig am 10.03. – 14.000,00\u00a0€ laut deinem Bescheid',
        detail:
          'Als bezahlt gilt sie, sobald deine Zahlungen auf „Einkommensteuer / Vorauszahlung (privat)“ die Beträge bis zu diesem Termin erreichen. Zahlungen gehen zuerst an das, was aus dem Vorjahr noch offen ist.',
        href: '/settings/tax',
        dueDate: '2027-03-10',
      },
    ]);
    t.bed.clock.set('2027-03-08T08:00:00.000Z');
    expect((await items()).map((item) => item.severity)).toEqual(['warning']);
    t.bed.clock.set('2027-03-11T08:00:00.000Z');
    expect((await items()).map((item) => item.severity)).toEqual(['urgent']);

    await bookOnCategory(t, {
      amountCents: -100_000,
      bookingDate: '2027-03-11',
      categoryKey: PREPAYMENT_CATEGORY_KEY,
    });
    expect(await items()).toEqual([]);
  });

  it('R-FRIST-02: nothing earlier than 14 days before the next date', async () => {
    t.bed.clock.set('2027-05-26T08:00:00.000Z');
    expect(await items()).toEqual([]);
    t.bed.clock.set('2027-05-27T08:00:00.000Z');
    expect((await items()).map((item) => [item.key, item.severity])).toEqual([
      ['tax-reserve.prepayments:2027-Q2', 'info'],
    ]);
  });

  it('R-FRIST-02: what the notice of last year left unpaid stays on the list after New Year, and is paid first', async () => {
    // 2027: 4 × 14.000 € due, 14.000 € paid – Q2 to Q4 are open on 05.01.2028.
    t.bed.clock.set('2028-01-05T08:00:00.000Z');
    expect((await items()).map((item) => [item.key, item.severity])).toEqual([
      ['tax-reserve.prepayments:2027-Q2', 'urgent'],
      ['tax-reserve.prepayments:2027-Q3', 'urgent'],
      ['tax-reserve.prepayments:2027-Q4', 'urgent'],
    ]);
    expect((await items()).at(-1)?.title).toBe(
      'Einkommensteuer-Vorauszahlung 2027 Q4 fällig am 10.12.2027 – 14.000,00\u00a0€ laut deinem Bescheid',
    );
    // 2028 with its own notice: a payment of 30.000 € first covers 28.000 € of 2027 (Q2, Q3),
    // 2.000 € remain for 2028 – Q4 of 2027 stays open, Q1 of 2028 is not paid by it.
    await json(await post(notice(2028, 500_000)), 201);
    await bookOnCategory(t, {
      amountCents: -3_000_000,
      bookingDate: '2028-01-05',
      categoryKey: PREPAYMENT_CATEGORY_KEY,
    });
    expect((await items()).map((item) => item.key)).toEqual(['tax-reserve.prepayments:2027-Q4']);
    t.bed.clock.set('2028-03-01T08:00:00.000Z');
    expect((await items()).map((item) => item.key)).toEqual([
      'tax-reserve.prepayments:2027-Q4',
      'tax-reserve.prepayments:2028-Q1',
    ]);
    const card = enabled(await overview());
    expect(card.prepayments?.quarters.map((quarter) => quarter.paid)).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('switched off: no entries, the card has nothing to show', async () => {
    t.bed.clock.set('2027-05-27T08:00:00.000Z');
    await json(await put({ enabled: false, rateBp: 3000 }));
    expect(await items()).toEqual([]);
    expect(await overview()).toEqual({ enabled: false, year: 2027 });
    const [entry] = (await auditEntries('tax_reserve.settings_changed')).slice(-1);
    expect(entry?.summary).toBe('Steuer-Rücklage ausgeschaltet');
  });
});

describe('the start category', () => {
  it('R-FRIST-02: the seeding and the migration for existing workspaces write the same values', async () => {
    // Found by their names: the numbers of the migrations can shift.
    // The texts of start categories were corrected later: that migration updates
    // the description the first one wrote.
    const migration = readdirSync(MIGRATIONS_FOLDER)
      .filter(
        (name) =>
          name.endsWith('_tax_reserve_category.sql') || name.endsWith('_start_category_texts.sql'),
      )
      .map((name) => readFileSync(path.join(MIGRATIONS_FOLDER, name), 'utf8'))
      .join('\n');
    const start = await t.inA((ctx) => getStartCategory(ctx, PREPAYMENT_CATEGORY_KEY));
    expect(start).toMatchObject({
      key: PREPAYMENT_CATEGORY_KEY,
      name: 'Einkommensteuer / Vorauszahlung (privat)',
      group: 'private',
      direction: 'private_withdrawal',
      euerPosition: 'euer.privat.entnahmen',
      allowsDirect: true,
      isSystem: true,
    });
    for (const value of [start?.key, start?.name, start?.description, start?.group]) {
      expect(migration).toContain(`'${String(value)}'`);
    }
  });

  it('is in workspace B too and has no effect on its profit', async () => {
    const before = await t.inA(
      (ctx) => reports.euerTotals(ctx, { year: 2027 }),
      t.bed.workspaces.b,
    );
    await bookOnCategory(
      t,
      { amountCents: -200_000, bookingDate: '2027-02-10', categoryKey: PREPAYMENT_CATEGORY_KEY },
      t.bed.workspaces.b,
    );
    const after = await t.inA((ctx) => reports.euerTotals(ctx, { year: 2027 }), t.bed.workspaces.b);
    expect(after.profitCents).toBe(before.profitCents);
    expect(after.withdrawalsCents).toBe(before.withdrawalsCents + 200_000);
  });
});
