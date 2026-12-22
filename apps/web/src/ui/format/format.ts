// Display formatting for the interface (`de-DE`). Money is formatted by packages/domain
// (the single place that knows the rules R-GELD-01…04); dates and relative days live here.
import { formatMoney as formatCents, isIsoDate } from '@billjack/domain';

const LOCALE = 'de-DE';

/** Cents as `1.234,56 €` (real minus sign, no-break space before the currency). */
export function formatMoney(cents: number, currency = 'EUR'): string {
  return formatCents(cents, currency);
}

function parseIsoDate(value: string): { year: number; month: number; day: number } {
  if (!isIsoDate(value)) throw new RangeError(`Not a valid business day (YYYY-MM-DD): ${value}`);
  const [year = 0, month = 0, day = 0] = value.split('-').map(Number);
  return { year, month, day };
}

/** A business day (`YYYY-MM-DD`) as `11.06.2027`. No time zone is involved. */
export function formatDate(value: string): string {
  const { year, month, day } = parseIsoDate(value);
  return `${String(day).padStart(2, '0')}.${String(month).padStart(2, '0')}.${String(year)}`;
}

/** Whole days between two business days (`to` minus `from`). */
export function daysBetween(from: string, to: string): number {
  const a = parseIsoDate(from);
  const b = parseIsoDate(to);
  const dayMs = 24 * 60 * 60 * 1000;
  return Math.round(
    (Date.UTC(b.year, b.month - 1, b.day) - Date.UTC(a.year, a.month - 1, a.day)) / dayMs,
  );
}

const relative = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });

/**
 * A business day relative to "today", for example `heute`, `morgen`, `in 5 Tagen`,
 * `vor 3 Tagen`. "Today" is passed in – the caller takes it from its clock.
 */
export function formatRelativeDays(value: string, today: string): string {
  return relative.format(daysBetween(today, value), 'day');
}
