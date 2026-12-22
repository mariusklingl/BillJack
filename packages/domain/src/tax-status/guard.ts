// The small-business guard of the overview (DSH-04, R-KU-04, R-KU-06, § 19 UStG): the received
// total turnover of the year against the two limits, with warning levels at 80 % and 95 % and a
// straight-line projection to the end of the year. Pure: the turnover comes from the caller.
import type { GuardGauge, SmallBusinessGuard, ThresholdLevel } from '@billjack/contracts';
import { FOUNDING_YEAR_LIMIT_CENTS, TURNOVER_LIMIT_CENTS } from '../invoice/threshold.ts';
import { divideRoundHalfUp } from '../money/money.ts';

/** 25.000 €: the turnover of a year above it ends the regime for the next year (and is the only limit in the founding year). */
const NEXT_YEAR_LIMIT_CENTS = FOUNDING_YEAR_LIMIT_CENTS;

/**
 * R-KU-04: the founding-year limit of 25.000 € applies only in the calendar
 * year the business started – the year in which the entry marked as founding year begins. In any
 * other year the same entry counts as an ordinary one. The check before finalizing and the
 * overview both decide it here.
 */
export function isFoundingYearIn(
  status: { readonly isFoundingYear: boolean; readonly validFrom: string } | null,
  year: number,
): boolean {
  return (
    status !== null && status.isFoundingYear && status.validFrom.startsWith(`${String(year)}-`)
  );
}

/** R-KU-04: a total turnover of the year before above 25.000 € ends the regime for this year. */
export function priorYearOverLimit(previousYearTurnoverCents: number): boolean {
  return previousYearTurnoverCents > NEXT_YEAR_LIMIT_CENTS;
}

const ORDER: readonly ThresholdLevel[] = ['ok', 'near_80', 'near_95', 'exceeded'];

/** `ok` below 80 %, `near_80` from 80 %, `near_95` from 95 %, `exceeded` above the limit. */
export function thresholdLevelOf(cents: number, limitCents: number): ThresholdLevel {
  if (cents > limitCents) return 'exceeded';
  const share = BigInt(cents) * 100n;
  const limit = BigInt(limitCents);
  if (share >= limit * 95n) return 'near_95';
  if (share >= limit * 80n) return 'near_80';
  return 'ok';
}

/** The more severe of two levels. */
export function worseLevel(a: ThresholdLevel, b: ThresholdLevel): ThresholdLevel {
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}

/** Whole percent of the limit, rounded down; never negative. */
export function percentOf(cents: number, limitCents: number): number {
  if (cents <= 0) return 0;
  return Number((BigInt(cents) * 100n) / BigInt(limitCents));
}

const daysInYear = (year: number): number =>
  (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;

/** 1 for 1 January … 365 or 366 for 31 December (`today` is `YYYY-MM-DD` of `year`). */
function dayOfYear(today: string): number {
  const [year = 0, month = 1, day = 1] = today.split('-').map(Number);
  return Math.round((Date.UTC(year, month - 1, day) - Date.UTC(year, 0, 1)) / 86_400_000) + 1;
}

/**
 * Straight-line projection: the turnover so far, scaled from the days passed (today included) to
 * the days of the year, rounded half up. Only for the running year; `null` otherwise.
 */
export function projectTurnover(input: {
  readonly year: number;
  readonly today: string;
  readonly turnoverCents: number;
}): number | null {
  if (!input.today.startsWith(`${String(input.year)}-`)) return null;
  const passed = dayOfYear(input.today);
  const total = daysInYear(input.year);
  if (input.turnoverCents <= 0) return Math.max(0, input.turnoverCents);
  return Number(divideRoundHalfUp(BigInt(input.turnoverCents) * BigInt(total), BigInt(passed)));
}

export interface GuardInput {
  /** The year shown; the guard is for the running year. */
  readonly year: number;
  /** `YYYY-MM-DD` */
  readonly today: string;
  /** R-KU-06 total turnover of `year`, received so far. */
  readonly turnoverCents: number;
  /** R-KU-06 total turnover of the year before. */
  readonly previousYearTurnoverCents: number;
  readonly isFoundingYear: boolean;
}

function gauge(kind: GuardGauge['kind'], limitCents: number, input: GuardInput): GuardGauge {
  const projected = projectTurnover(input);
  return {
    kind,
    limitCents,
    percent: percentOf(input.turnoverCents, limitCents),
    level: thresholdLevelOf(input.turnoverCents, limitCents),
    projectedCents: projected,
    projectedLevel: projected === null ? null : thresholdLevelOf(projected, limitCents),
  };
}

/**
 * R-KU-04: the turnover of the year against 25.000 € (decides next year) and 100.000 € (decides
 * this year), in the founding year against 25.000 € only. The level is the highest of the gauges
 * for the turnover received; the projection is a forecast and does not set it.
 */
export function assessSmallBusinessGuard(input: GuardInput): SmallBusinessGuard {
  const gauges = input.isFoundingYear
    ? [gauge('current_year', FOUNDING_YEAR_LIMIT_CENTS, input)]
    : [
        gauge('next_year', NEXT_YEAR_LIMIT_CENTS, input),
        gauge('current_year', TURNOVER_LIMIT_CENTS, input),
      ];
  return {
    year: input.year,
    isFoundingYear: input.isFoundingYear,
    turnoverCents: input.turnoverCents,
    previousYearTurnoverCents: input.previousYearTurnoverCents,
    previousYearOverLimit: priorYearOverLimit(input.previousYearTurnoverCents),
    gauges,
    level: gauges.map((entry) => entry.level).reduce(worseLevel, 'ok'),
  };
}
