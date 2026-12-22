// What other modules may use of the reports module (module boundaries, docs/conventions.md). Reading only.
//
// For the dashboard: `euerTotals`, `monthlyTotals`, `profitOfYear`,
// `turnoverOfYears`, `yearEndSummary`, `filingDeadline`.
// For the tax reserve: `profitOfYear` and `reverseChargeOfYear`.
// For fixed assets: `registerNonCashSource` – depreciation, disposals and
// residual book values come into the EÜR through it (R-AFA-02); without a source they stay 0.
// For the statement coverage: `registerYearEndHint` – a line of the year-end
// check that tells and never blocks.
import type { EuerTotals, ReverseChargeOverview, YearEndCheckCode } from '@billjack/contracts';
import { euerFilingDeadline } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import { euerReport, type PeriodQuery } from './euer.ts';
import { monthlyTotals as monthlyEuerTotals } from './monthly.ts';
import { reverseChargeOverview, yearEndCheck } from './service.ts';

export { registerNonCashSource, type NonCashBooking, type NonCashSource } from './non-cash.ts';
export {
  registerYearEndHint,
  YEAR_END_HINT_CODES,
  type YearEndHintCode,
  type YearEndHintSource,
} from './year-end-hints.ts';

/** Income, expense, profit, Entnahmen and Einlagen of a year, quarter or month (R-EUR-01). */
export async function euerTotals(ctx: Ctx, period: PeriodQuery): Promise<EuerTotals> {
  return (await euerReport(ctx, period)).totals;
}

/** The profit (negative: loss) of a year in cents – of a closed year as it was closed. */
export async function profitOfYear(ctx: Ctx, year: number): Promise<number> {
  return (await euerTotals(ctx, { year })).profitCents;
}

/**
 * The total turnover by § 19 UStG of a year and of the year before (R-KU-06), from the payments
 * of invoices taxable in Germany – not the Betriebseinnahmen.
 */
export async function turnoverOfYears(
  ctx: Ctx,
  year: number,
): Promise<{ currentCents: number; previousCents: number }> {
  const current = await euerReport(ctx, { year });
  const previous = await euerReport(ctx, { year: year - 1 });
  return {
    currentCents: current.totalTurnoverCents,
    previousCents: previous.totalTurnoverCents,
  };
}

export interface YearEndSummary {
  readonly taxYear: number;
  readonly closed: boolean;
  readonly closable: boolean;
  /** Blockers that are still open. */
  readonly openBlockers: readonly YearEndCheckCode[];
  /** Hints that are still open. */
  readonly openHints: readonly YearEndCheckCode[];
  readonly deadline: { readonly date: string; readonly moved: boolean };
}

/** The result of the year-end check in short (RPT-06). */
export async function yearEndSummary(ctx: Ctx, year: number): Promise<YearEndSummary> {
  const check = await yearEndCheck(ctx, year);
  const open = (severity: 'blocker' | 'hint') =>
    check.items.filter((item) => item.severity === severity && !item.done).map((item) => item.code);
  return {
    taxYear: year,
    closed: check.snapshot !== null,
    closable: check.closable,
    openBlockers: open('blocker'),
    openHints: open('hint'),
    deadline: check.deadline,
  };
}

/**
 * The EÜR totals of the twelve months of a year (January first), calculated from one reading of
 * the bookings – for the monthly chart of the overview (DSH-02).
 */
export function monthlyTotals(ctx: Ctx, year: number): Promise<EuerTotals[]> {
  return monthlyEuerTotals(ctx, year);
}

/** The day the Anlage EÜR of a year is due without an adviser (R-FRIST-01). */
export function filingDeadline(taxYear: number): { date: string; moved: boolean } {
  return euerFilingDeadline(taxYear);
}

/**
 * The § 13b tax of a year per quarter (R-KU-09), as `GET /reports/reverse-charge` shows it – for
 * information next to the tax reserve. Reading only.
 */
export function reverseChargeOfYear(ctx: Ctx, year: number): Promise<ReverseChargeOverview> {
  return reverseChargeOverview(ctx, year);
}
