// Time for services: the current instant and "today" in the workspace's time zone
// (docs/architecture.md §11). Business logic never calls `new Date()` itself.
import type { Clock } from './contract.ts';

/** Where the kernel reads the current instant from. Tests pass a controllable one. */
export type Now = () => Date;

export const systemNow: Now = () => new Date();

/** The time zone of business dates when nothing else is configured. */
export const DEFAULT_TIME_ZONE = 'Europe/Berlin';

const dateFormats = new Map<string, Intl.DateTimeFormat>();

/** The calendar date (`YYYY-MM-DD`) of an instant in an IANA time zone. */
export function businessDate(instant: Date, timeZone: string): string {
  let format = dateFormats.get(timeZone);
  if (!format) {
    // Throws a RangeError for an unknown time zone – never silently falls back to UTC.
    format = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    dateFormats.set(timeZone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(instant).map((p) => [p.type, p.value]));
  return `${parts['year']}-${parts['month']}-${parts['day']}`;
}

/** A clock for one workspace: `now` from the source, `today` in the workspace's time zone. */
export function clockFor(timeZone: string, now: Now = systemNow): Clock {
  businessDate(new Date(0), timeZone); // validate the time zone once, up front
  return {
    now: () => new Date(now().getTime()),
    today: () => businessDate(now(), timeZone),
  };
}

/** A clock fixed at one instant – for tests of services that only read the time. */
export function fixedClock(instant: Date | string, timeZone = DEFAULT_TIME_ZONE): Clock {
  return clockFor(timeZone, testNow(instant).now);
}

/** A time source that stands still until a test moves it. */
export interface TestNow {
  readonly now: Now;
  set(instant: Date | string): void;
  advance(milliseconds: number): void;
}

export function testNow(start: Date | string): TestNow {
  let current = new Date(start);
  return {
    now: () => new Date(current.getTime()),
    set: (instant) => {
      current = new Date(instant);
    },
    advance: (milliseconds) => {
      current = new Date(current.getTime() + milliseconds);
    },
  };
}
