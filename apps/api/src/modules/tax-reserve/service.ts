// Application logic of the tax reserve. BillJack computes no tax: the target is
// the profit of the running year from the EÜR times the rate the user chose (R-RES-01), what was
// paid is read from the allocations on the category "Einkommensteuer / Vorauszahlung (privat)",
// and the prepayment dates come from § 37 Abs. 1 EStG with the amounts of the notice she entered
// (R-FRIST-02). Settings and notices are only ever appended; each append emits one event. Reading
// functions never write.
import {
  taxReserveEvents,
  type CreateTaxPrepaymentNoticeRequest,
  type SaveTaxReserveSettingsRequest,
  type TaxPrepaymentNotice,
  type TaxPrepaymentNoticeList,
  type TaxReserveOverview,
  type TaxReserveSettings,
} from '@billjack/contracts';
import { prepaymentSchedule, reserveBalance, reserveTarget } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import * as allocation from '../allocation/public.ts';
import * as banking from '../banking/public.ts';
import * as categories from '../categories/public.ts';
import * as reports from '../reports/public.ts';
import * as repo from './repo.ts';

/** The start category the payments are read from (categories module, migration 0035). */
export const PREPAYMENT_CATEGORY_KEY = 'income_tax_prepayment';

const yearOf = (day: string): number => Number(day.slice(0, 4));

/** 3000 → "30,00 %" – for audit sentences, in integers. */
export function rateText(rateBp: number): string {
  return `${String(Math.trunc(rateBp / 100))},${String(rateBp % 100).padStart(2, '0')} %`;
}

// ── settings ────────────────────────────────────────────────────────────────────────────────

/** `GET /tax-reserve/settings` – off and without a rate until the first save. */
export async function getSettings(ctx: Ctx): Promise<TaxReserveSettings> {
  const current = await repo.currentSetting(ctx, ctx.clock.today());
  const history = await repo.settingHistory(ctx);
  return {
    enabled: current?.enabled ?? false,
    rateBp: current?.rateBp ?? null,
    validFrom: current?.validFrom ?? null,
    history: history.map((row) => ({
      id: row.id,
      enabled: row.enabled,
      rateBp: row.rateBp,
      validFrom: row.validFrom,
      createdAt: row.createdAt.toISOString(),
    })),
  };
}

/**
 * `PUT /tax-reserve/settings` – appends a row that applies from today. Saving what applies
 * already appends nothing and emits nothing.
 */
export async function saveSettings(
  ctx: Ctx,
  input: SaveTaxReserveSettingsRequest,
): Promise<TaxReserveSettings> {
  const today = ctx.clock.today();
  const before = await repo.currentSetting(ctx, today);
  if (before && before.enabled === input.enabled && before.rateBp === input.rateBp) {
    return getSettings(ctx);
  }
  const row = await repo.insertSetting(ctx, {
    enabled: input.enabled,
    rateBp: input.rateBp,
    validFrom: today,
  });
  const summary = input.enabled
    ? `Steuer-Rücklage eingeschaltet, Satz ${rateText(input.rateBp ?? 0)}`
    : 'Steuer-Rücklage ausgeschaltet';
  await ctx.emit(
    taxReserveEvents.SettingsChanged,
    { settingId: row.id, enabled: row.enabled, rateBp: row.rateBp, validFrom: row.validFrom },
    {
      entity: { type: 'tax_reserve_setting', id: row.id },
      summary,
      diff: {
        enabled: { from: before?.enabled ?? false, to: row.enabled },
        rateBp: { from: before?.rateBp ?? null, to: row.rateBp },
      },
    },
  );
  return getSettings(ctx);
}

// ── notices ─────────────────────────────────────────────────────────────────────────────────

function toNotice(row: repo.NoticeRow, current: boolean): TaxPrepaymentNotice {
  return {
    id: row.id,
    taxYear: row.taxYear,
    q1Cents: row.q1Cents,
    q2Cents: row.q2Cents,
    q3Cents: row.q3Cents,
    q4Cents: row.q4Cents,
    totalCents: row.q1Cents + row.q2Cents + row.q3Cents + row.q4Cents,
    noticeDate: row.noticeDate,
    current,
    createdAt: row.createdAt.toISOString(),
  };
}

/** `GET /tax-reserve/notices` – newest first; the first one of each year applies. */
export async function listNotices(ctx: Ctx, year?: number): Promise<TaxPrepaymentNoticeList> {
  const seen = new Set<number>();
  return {
    items: (await repo.listNotices(ctx, year)).map((row) => {
      const current = !seen.has(row.taxYear);
      seen.add(row.taxYear);
      return toNotice(row, current);
    }),
  };
}

/** `POST /tax-reserve/notices` – a new notice; it replaces earlier ones of its year. */
export async function createNotice(
  ctx: Ctx,
  input: CreateTaxPrepaymentNoticeRequest,
): Promise<TaxPrepaymentNotice> {
  const row = await repo.insertNotice(ctx, {
    taxYear: input.taxYear,
    q1Cents: input.q1Cents,
    q2Cents: input.q2Cents,
    q3Cents: input.q3Cents,
    q4Cents: input.q4Cents,
    noticeDate: input.noticeDate,
  });
  const notice = toNotice(row, true);
  await ctx.emit(
    taxReserveEvents.NoticeRecorded,
    {
      noticeId: row.id,
      taxYear: row.taxYear,
      q1Cents: row.q1Cents,
      q2Cents: row.q2Cents,
      q3Cents: row.q3Cents,
      q4Cents: row.q4Cents,
      totalCents: notice.totalCents,
    },
    {
      entity: { type: 'tax_prepayment_notice', id: row.id },
      summary: `Vorauszahlungen ${String(row.taxYear)} laut Bescheid erfasst`,
    },
  );
  return notice;
}

// ── figures ─────────────────────────────────────────────────────────────────────────────────

/**
 * What was paid in `year` on the category "Einkommensteuer / Vorauszahlung (privat)": the net
 * outflow of the allocations recognized in the year (payment day), never below 0. Without the
 * category: 0 and no category.
 */
export async function paidInYear(
  ctx: Ctx,
  year: number,
): Promise<{ categoryId: string | null; paidCents: number }> {
  const category = await categories.getStartCategory(ctx, PREPAYMENT_CATEGORY_KEY);
  if (!category) return { categoryId: null, paidCents: 0 };
  const rows = await allocation.sumByCategory(ctx, {
    from: `${String(year)}-01-01`,
    to: `${String(year)}-12-31`,
  });
  const flow = rows
    .filter((row) => row.categoryId === category.id)
    .reduce((sum, row) => sum + row.amountCents + row.privateCents, 0);
  return { categoryId: category.id, paidCents: Math.max(0, -flow) };
}

type Prepayments = NonNullable<Extract<TaxReserveOverview, { enabled: true }>['prepayments']>;

/** The applying notice of a year with its four dates and what of it is paid (R-FRIST-02). */
export async function prepaymentsOfYear(
  ctx: Ctx,
  year: number,
  paidCents: number,
): Promise<Prepayments | null> {
  const notice = await repo.currentNotice(ctx, year);
  if (!notice) return null;
  return {
    noticeId: notice.id,
    noticeDate: notice.noticeDate,
    totalCents: notice.q1Cents + notice.q2Cents + notice.q3Cents + notice.q4Cents,
    quarters: prepaymentSchedule({
      year,
      amountsCents: [notice.q1Cents, notice.q2Cents, notice.q3Cents, notice.q4Cents],
      paidCents,
    }),
  };
}

/**
 * The prepayments of `year` and what is still open of those of the year before (R-FRIST-02).
 * A payment on the category goes first to what the notice of the previous year
 * left unpaid – the fourth quarter, due on 10.12., is often paid only after the turn of the
 * year – and only the rest to the quarters of `year`. `previous` lists the quarters of the
 * previous year's notice; `null` without a notice for that year.
 */
export async function prepaymentStanding(
  ctx: Ctx,
  year: number,
): Promise<{ readonly current: Prepayments | null; readonly previous: Prepayments | null }> {
  const { paidCents } = await paidInYear(ctx, year);
  const before = await repo.currentNotice(ctx, year - 1);
  let carriedCents = 0;
  let previous: Prepayments | null = null;
  if (before) {
    const paidBefore = (await paidInYear(ctx, year - 1)).paidCents;
    const dueBefore = before.q1Cents + before.q2Cents + before.q3Cents + before.q4Cents;
    carriedCents = Math.min(paidCents, Math.max(0, dueBefore - paidBefore));
    previous = await prepaymentsOfYear(ctx, year - 1, paidBefore + carriedCents);
  }
  return { current: await prepaymentsOfYear(ctx, year, paidCents - carriedCents), previous };
}

/** Whether the reserve is switched on today, and with which rate. */
export async function activeRate(ctx: Ctx): Promise<number | null> {
  const setting = await repo.currentSetting(ctx, ctx.clock.today());
  return setting?.enabled ? setting.rateBp : null;
}

/** `GET /tax-reserve` – the card "Rücklage" of the overview; reads only. */
export async function overview(ctx: Ctx): Promise<TaxReserveOverview> {
  const today = ctx.clock.today();
  const year = yearOf(today);
  const rateBp = await activeRate(ctx);
  if (rateBp === null) return { enabled: false, year };

  // R-RES-01: the profit from the same source as the EÜR and the overview.
  const profitCents = await reports.profitOfYear(ctx, year);
  const targetCents = reserveTarget(profitCents, rateBp);
  const { categoryId, paidCents } = await paidInYear(ctx, year);
  const { openCents, overpaidCents } = reserveBalance(targetCents, paidCents);

  const bankAccounts = (await banking.listPaymentAccountsReadOnly(ctx)).filter(
    (account) => account.kind === 'bank',
  );
  const lastImportAt = bankAccounts
    .map((account) => account.lastImportAt)
    .filter((at): at is string => at !== null)
    .toSorted()
    .at(-1);

  // For information only: § 13b of the running quarter, as the report shows it.
  const period = `${String(year)}-Q${String(Math.ceil(Number(today.slice(5, 7)) / 3))}`;
  const reverseCharge = await reports.reverseChargeOfYear(ctx, year);

  return {
    enabled: true,
    year,
    today,
    rateBp,
    profitCents,
    targetCents,
    paidCents,
    openCents,
    overpaidCents,
    categoryId,
    bankBalance: {
      totalCents: bankAccounts.reduce((sum, account) => sum + account.balanceCents, 0),
      accountCount: bankAccounts.length,
      lastImportAt: lastImportAt ?? null,
    },
    reverseCharge: {
      period,
      taxCents: reverseCharge.quarters.find((quarter) => quarter.period === period)?.taxCents ?? 0,
    },
    prepayments: (await prepaymentStanding(ctx, year)).current,
  };
}
