// Periods and deadlines of the reports: a year, quarter or month as days (RPT-01), the window of
// the ten-day rule (R-EUR-06), and the filing deadlines with the working-day rule (R-FRIST-01).
import type { ReportPeriod } from '@billjack/contracts';

const pad = (value: number): string => String(value).padStart(2, '0');

const lastDayOfMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0)).getUTCDate();

/** The days of a year, or of one of its quarters or months. */
export function reportPeriodOf(query: {
  readonly year: number;
  readonly quarter?: number | undefined;
  readonly month?: number | undefined;
}): ReportPeriod {
  const { year } = query;
  if (query.month !== undefined) {
    return {
      kind: 'month',
      from: `${String(year)}-${pad(query.month)}-01`,
      to: `${String(year)}-${pad(query.month)}-${pad(lastDayOfMonth(year, query.month))}`,
    };
  }
  if (query.quarter !== undefined) {
    const first = (query.quarter - 1) * 3 + 1;
    const last = first + 2;
    return {
      kind: 'quarter',
      from: `${String(year)}-${pad(first)}-01`,
      to: `${String(year)}-${pad(last)}-${pad(lastDayOfMonth(year, last))}`,
    };
  }
  return { kind: 'year', from: `${String(year)}-01-01`, to: `${String(year)}-12-31` };
}

/** 22.12. of `year` to 10.01. of the next year: payments the ten-day rule looks at (R-EUR-06). */
export function yearChangeWindow(year: number): { from: string; to: string } {
  return { from: `${String(year)}-12-22`, to: `${String(year + 1)}-01-10` };
}

/**
 * R-EUR-06/R-EUR-07: the first day `year` may be closed – the day after the window of the ten-day
 * rule (11.01. of the next year). Until then a recurring payment of the turn of the year may still
 * belong to `year` (§ 11 Abs. 2 Satz 2 EStG, "zwingend"), and a locked year would refuse it.
 */
export function yearClosableFrom(year: number): string {
  return `${String(year + 1)}-01-11`;
}

const isoOf = (date: Date): string =>
  `${String(date.getUTCFullYear())}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

const addDays = (date: Date, days: number): Date =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + days));

/** Easter Sunday (Gregorian calendar, anonymous algorithm). */
function easterSunday(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

/**
 * The public holidays that apply in every German state. Holidays of single states (e.g.
 * Epiphany, Corpus Christi, Reformation Day) are not included – a deadline that falls on one of
 * them is shown one day too early at worst, never too late.
 */
export function nationwideHolidays(year: number): string[] {
  const easter = easterSunday(year);
  return [
    `${String(year)}-01-01`,
    isoOf(addDays(easter, -2)),
    isoOf(addDays(easter, 1)),
    `${String(year)}-05-01`,
    isoOf(addDays(easter, 39)),
    isoOf(addDays(easter, 50)),
    `${String(year)}-10-03`,
    `${String(year)}-12-25`,
    `${String(year)}-12-26`,
  ].sort();
}

/** The day itself, or the next day that is no Saturday, Sunday or public holiday (§ 108 Abs. 3 AO). */
export function nextWorkingDay(day: string): string {
  let date = new Date(`${day}T00:00:00.000Z`);
  for (;;) {
    const weekday = date.getUTCDay();
    const iso = isoOf(date);
    if (
      weekday !== 0 &&
      weekday !== 6 &&
      !nationwideHolidays(date.getUTCFullYear()).includes(iso)
    ) {
      return iso;
    }
    date = addDays(date, 1);
  }
}

/** R-FRIST-01: the Anlage EÜR is due on 31 July of the following year, or the next working day. */
export function euerFilingDeadline(taxYear: number): { date: string; moved: boolean } {
  const nominal = `${String(taxYear + 1)}-07-31`;
  const date = nextWorkingDay(nominal);
  return { date, moved: date !== nominal };
}

/** R-KU-09 / R-FRIST-01: a quarter (`2027-Q2`) is declared by the 10th after it, or the next working day. */
export function reverseChargeDeadline(quarter: string): string {
  const match = /^(\d{4})-Q([1-4])$/.exec(quarter);
  if (!match) throw new RangeError(`Not a quarter: ${quarter}`);
  const year = Number(match[1]);
  const index = Number(match[2]);
  const nominal =
    index === 4 ? `${String(year + 1)}-01-10` : `${String(year)}-${pad(index * 3 + 1)}-10`;
  return nextWorkingDay(nominal);
}
