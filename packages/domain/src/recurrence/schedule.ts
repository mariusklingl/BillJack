// The dates of a recurring invoice and the service period each one bills (R-ABO-01, R-ABO-02,
// R-ABO-06, REC-03, REC-04, REC-07). Business days are `YYYY-MM-DD`; "today" comes from the caller.
//
// Every date is computed from the start date, never from the date before it (R-ABO-01): a
// monthly schedule starting on 31.01. runs on 28.02. (29.02. in a leap year) and on 31.03. again.
import type { Cents, IntervalUnit, ServicePeriodRule } from '@billjack/contracts';
import { divideRoundHalfUp } from '../money/money.ts';
import { addDays } from '../invoice/dates.ts';

export interface Schedule {
  readonly intervalCount: number;
  readonly intervalUnit: IntervalUnit;
  readonly startDate: string;
  readonly endDate: string | null;
  readonly servicePeriodRule: ServicePeriodRule;
}

export interface ServicePeriod {
  readonly start: string;
  readonly end: string;
}

export interface Occurrence {
  /** The scheduled date (the key of its run). */
  readonly date: string;
  /** `null` with the rule `none`. */
  readonly servicePeriod: ServicePeriod | null;
}

// ───────────────────────────── calendar helpers ─────────────────────────────

function parts(date: string): [number, number, number] {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return [year, month, day];
}

const pad = (value: number, length = 2): string => String(value).padStart(length, '0');

const iso = (year: number, month: number, day: number): string =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

/** Days of a month (`month` 1–12). */
function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The month `months` after the month of (year, month), as [year, month 1–12]. */
function shiftMonth(year: number, month: number, months: number): [number, number] {
  const index = year * 12 + (month - 1) + months;
  return [Math.floor(index / 12), (index % 12) + 1];
}

/**
 * R-ABO-01: `months` after `date`, on the day of `date` – or on the last day of the target month
 * when that month is shorter (31.01. + 1 → 28.02.).
 */
export function addMonthsClamped(date: string, months: number): string {
  const [year, month, day] = parts(date);
  const [targetYear, targetMonth] = shiftMonth(year, month, months);
  return iso(targetYear, targetMonth, Math.min(day, daysInMonth(targetYear, targetMonth)));
}

const lastOfMonth = (year: number, month: number): string =>
  iso(year, month, daysInMonth(year, month));

function daysBetween(from: string, to: string): number {
  const [y1, m1, d1] = parts(from);
  const [y2, m2, d2] = parts(to);
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

function monthsBetween(from: string, to: string): number {
  const [y1, m1] = parts(from);
  const [y2, m2] = parts(to);
  return (y2 - y1) * 12 + (m2 - m1);
}

// ───────────────────────────── dates of the schedule ─────────────────────────────

/** The length of one interval in months; `null` for days and weeks. */
export function intervalMonths(schedule: Pick<Schedule, 'intervalCount' | 'intervalUnit'>) {
  if (schedule.intervalUnit === 'month') return schedule.intervalCount;
  if (schedule.intervalUnit === 'year') return schedule.intervalCount * 12;
  return null;
}

function intervalDays(schedule: Pick<Schedule, 'intervalCount' | 'intervalUnit'>): number {
  return schedule.intervalUnit === 'week' ? schedule.intervalCount * 7 : schedule.intervalCount;
}

/** The `index`-th date (0 = the start date), ignoring the end date (R-ABO-01). */
export function occurrenceDate(schedule: Schedule, index: number): string {
  const months = intervalMonths(schedule);
  if (months !== null) return addMonthsClamped(schedule.startDate, index * months);
  return addDays(schedule.startDate, index * intervalDays(schedule));
}

/** The index of the first date on or after `date` (0 when `date` is before the start). */
function firstIndexOnOrAfter(schedule: Schedule, date: string): number {
  if (date <= schedule.startDate) return 0;
  const months = intervalMonths(schedule);
  // An estimate from the distance, then corrected: the clamping of R-ABO-01 moves a date by a
  // few days at most, so one or two steps settle it.
  let index =
    months !== null
      ? Math.max(0, Math.floor(monthsBetween(schedule.startDate, date) / months))
      : Math.max(0, Math.floor(daysBetween(schedule.startDate, date) / intervalDays(schedule)));
  while (index > 0 && occurrenceDate(schedule, index - 1) >= date) index -= 1;
  while (occurrenceDate(schedule, index) < date) index += 1;
  return index;
}

const withinEnd = (schedule: Schedule, date: string): boolean =>
  schedule.endDate === null || date <= schedule.endDate;

/** The first date on or after `date`; `null` when it lies after the end date. */
export function firstDateOnOrAfter(schedule: Schedule, date: string): string | null {
  const next = occurrenceDate(schedule, firstIndexOnOrAfter(schedule, date));
  return withinEnd(schedule, next) ? next : null;
}

/** The first date after `date`, the end date ignored (for "the day before the next run"). */
function dateAfterIgnoringEnd(schedule: Schedule, date: string): string {
  return occurrenceDate(schedule, firstIndexOnOrAfter(schedule, addDays(date, 1)));
}

/** The date after `date`; `null` when it lies after the end date. */
export function dateAfter(schedule: Schedule, date: string): string | null {
  const next = dateAfterIgnoringEnd(schedule, date);
  return withinEnd(schedule, next) ? next : null;
}

/** How many dates `nextRunFrom` steps over at most before it gives up (a schedule of days). */
const MAX_STEPS_OVER_BILLED = 2000;

/**
 * Where a new or changed schedule (or a resumed template) continues: the first date from `today`
 * on that comes after the latest run – and whose service period starts after `billedUntil`, the
 * last day the template has billed already (R-ABO-05). A changed rule, start day or interval
 * therefore never bills a period again; dates whose period was billed are stepped over. Dates in
 * the past are never billed by saving or resuming. `null`: no such date left.
 */
export function nextRunFrom(
  schedule: Schedule,
  today: string,
  lastPeriodStart: string | null,
  billedUntil: string | null = null,
): string | null {
  const afterLast = lastPeriodStart === null ? today : addDays(lastPeriodStart, 1);
  let date = firstDateOnOrAfter(schedule, afterLast > today ? afterLast : today);
  for (let step = 0; date !== null && isBilledAlready(schedule, date, billedUntil); step += 1) {
    if (step >= MAX_STEPS_OVER_BILLED) return null;
    date = dateAfter(schedule, date);
  }
  return date;
}

/**
 * R-ABO-05: whether a run on `date` would bill something up to `billedUntil` again – its service
 * period (without a period: the date itself) starts on or before that day. Service periods of one
 * schedule follow each other, so the start decides.
 */
export function isBilledAlready(
  schedule: Schedule,
  date: string,
  billedUntil: string | null,
): boolean {
  if (billedUntil === null) return false;
  return (servicePeriodOf(schedule, date)?.start ?? date) <= billedUntil;
}

// ───────────────────────────── service period ─────────────────────────────

/**
 * R-ABO-02: what a run on `date` bills.
 * - `calendar_month`: the calendar months of one interval starting with the month of the run
 *   (monthly: the month of the run – 07.07. → 01.07.–31.07.).
 * - `previous_month`: as many months right before the month of the run.
 * - `run_to_next`: from the run to the day before the next run ("Termin zu Termin"; RE-681:
 *   10.12. → 10.12.–09.01.). The end date does not shorten the last period.
 * - `none`: no period.
 */
export function servicePeriodOf(schedule: Schedule, date: string): ServicePeriod | null {
  switch (schedule.servicePeriodRule) {
    case 'none':
      return null;
    case 'run_to_next':
      return { start: date, end: addDays(dateAfterIgnoringEnd(schedule, date), -1) };
    case 'calendar_month':
    case 'previous_month': {
      // The contract allows the month rules only with months or years (one month otherwise).
      const months = intervalMonths(schedule) ?? 1;
      const [year, month] = parts(date);
      const offset = schedule.servicePeriodRule === 'calendar_month' ? 0 : -months;
      const [startYear, startMonth] = shiftMonth(year, month, offset);
      const [endYear, endMonth] = shiftMonth(startYear, startMonth, months - 1);
      return { start: iso(startYear, startMonth, 1), end: lastOfMonth(endYear, endMonth) };
    }
  }
}

export function occurrenceOf(schedule: Schedule, date: string): Occurrence {
  return { date, servicePeriod: servicePeriodOf(schedule, date) };
}

/** REC-07: up to `count` dates from `from` on (inclusive), each with its service period. */
export function upcomingOccurrences(schedule: Schedule, from: string, count: number): Occurrence[] {
  const result: Occurrence[] = [];
  let date = firstDateOnOrAfter(schedule, from);
  while (date !== null && result.length < count) {
    result.push(occurrenceOf(schedule, date));
    date = dateAfter(schedule, date);
  }
  return result;
}

export interface DueRuns {
  /** The dates to bill now, oldest first; at most `max`. */
  readonly dates: string[];
  /** Where the schedule continues afterwards; `null`: the end date is reached (R-ABO-08). */
  readonly next: string | null;
  /** More dates were due than `max`: they follow with the next job run (R-ABO-06). */
  readonly backlog: boolean;
}

/**
 * R-ABO-06: the dates from `nextRunDate` up to `today` (inclusive), at most `max` – missed dates
 * are made up, oldest first.
 */
export function dueRuns(
  schedule: Schedule,
  nextRunDate: string | null,
  today: string,
  max: number,
): DueRuns {
  const dates: string[] = [];
  let date = nextRunDate === null ? null : firstDateOnOrAfter(schedule, nextRunDate);
  while (date !== null && date <= today && dates.length < max) {
    dates.push(date);
    date = dateAfter(schedule, date);
  }
  return { dates, next: date, backlog: date !== null && date <= today };
}

// ───────────────────────────── money ─────────────────────────────

/**
 * The total of one invoice converted to one month (REC-01 "Monatswert"), rounded commercially:
 * a month of a monthly schedule, 1/12 of a year, 52/12 of a week, 365/12 of a day.
 */
export function monthlyValueCents(
  grossCents: Cents,
  schedule: Pick<Schedule, 'intervalCount' | 'intervalUnit'>,
): Cents {
  const gross = BigInt(grossCents);
  const count = BigInt(schedule.intervalCount);
  switch (schedule.intervalUnit) {
    case 'month':
      return Number(divideRoundHalfUp(gross, count));
    case 'year':
      return Number(divideRoundHalfUp(gross, 12n * count));
    case 'week':
      return Number(divideRoundHalfUp(gross * 52n, 12n * count));
    case 'day':
      return Number(divideRoundHalfUp(gross * 365n, 12n * count));
  }
}
