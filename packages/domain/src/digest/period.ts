// When a brief is due and which period it belongs to. Business days are `YYYY-MM-DD`; "today"
// always comes from the caller (the workspace's clock).
import type { DigestCadence } from '@billjack/contracts';
import { nextWorkingDay } from '../euer/calc/period.ts';

const DAY_MS = 86_400_000;

function utcOf(date: string): Date {
  return new Date(`${date}T00:00:00.000Z`);
}

/** ISO weekday of a day: 1 = Monday … 7 = Sunday. */
export function isoWeekday(date: string): number {
  return utcOf(date).getUTCDay() || 7;
}

/**
 * The ISO 8601 week of a day as `2027-W23`. The week belongs to the year of its Thursday, so the
 * first days of January may still be week 52/53 of the year before, the last days of December
 * week 01 of the next.
 */
export function isoWeekKey(date: string): string {
  const day = utcOf(date);
  const thursday = new Date(day.getTime() + (4 - isoWeekday(date)) * DAY_MS);
  const year = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(year, 0, 4));
  const firstWeekThursday = new Date(
    firstThursday.getTime() + (4 - (firstThursday.getUTCDay() || 7)) * DAY_MS,
  );
  const week = Math.round((thursday.getTime() - firstWeekThursday.getTime()) / (7 * DAY_MS)) + 1;
  return `${String(year)}-W${String(week).padStart(2, '0')}`;
}

/** The month of a day as `2027-06`. */
export function monthKey(date: string): string {
  return date.slice(0, 7);
}

/** The period a brief of this cadence belongs to on this day. */
export function digestPeriodKey(cadence: DigestCadence, today: string): string {
  return cadence === 'weekly' ? isoWeekKey(today) : monthKey(today);
}

/** The first day of the month that is no weekend and no nationwide public holiday. */
export function firstWorkingDayOfMonth(month: string): string {
  return nextWorkingDay(`${month}-01`);
}

export interface DigestSchedule {
  readonly cadence: DigestCadence;
  /** ISO weekday, only used for `weekly`. */
  readonly weekday: number;
}

/**
 * True when a brief is due on this day: on the chosen weekday (weekly) or on the first working
 * day of the month (monthly). Public holidays do not move a weekly brief – it is a reminder,
 * not a deadline.
 */
export function isDigestDue(schedule: DigestSchedule, today: string): boolean {
  if (schedule.cadence === 'weekly') return isoWeekday(today) === schedule.weekday;
  return today === firstWorkingDayOfMonth(monthKey(today));
}
