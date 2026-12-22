import { isIsoDate } from '@billjack/domain';

// Business days travel as `YYYY-MM-DD` strings. A `Date` exists only inside the calendar
// (local noon, so no time zone can shift the day) and never leaves this block.

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

export const toIso = (year: number, month: number, day: number): string =>
  `${pad(year, 4)}-${pad(month)}-${pad(day)}`;

/** Today's business day from the local clock. */
export function todayIso(): string {
  const now = new Date();
  return toIso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function parts(iso: string): [number, number, number] {
  const [y = 0, m = 0, d = 0] = iso.split('-').map(Number);
  return [y, m, d];
}

/** For the calendar only. */
export function isoToDate(iso: string): Date {
  const [y, m, d] = parts(iso);
  return new Date(y, m - 1, d, 12);
}

export function dateToIso(date: Date): string {
  return toIso(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** `2027-06-14` → `14.06.2027`. */
export function isoToGerman(iso: string): string {
  const [y, m, d] = parts(iso);
  return `${pad(d)}.${pad(m)}.${pad(y, 4)}`;
}

/**
 * What a person types → ISO date. `14.6.` and `14.6` take the year of `today`, `14.6.27` means
 * 2027, `14.06.2027` is complete; an ISO date is taken as it is. `''` → `null` (empty),
 * a day that does not exist (31.06.) or text that is no date → `undefined`.
 */
export function parseGermanDate(text: string, today: string): string | null | undefined {
  const value = text.trim();
  if (value === '') return null;
  if (isIsoDate(value)) return value;
  const match = /^(\d{1,2})\.\s*(\d{1,2})\.?(?:\s*(\d{2}|\d{4}))?$/.exec(value);
  if (!match) return undefined;
  const day = Number(match[1]);
  const month = Number(match[2]);
  const currentYear = parts(today)[0];
  const typed = match[3];
  const year =
    typed === undefined ? currentYear : typed.length === 2 ? 2000 + Number(typed) : Number(typed);
  const iso = toIso(year, month, day);
  return isIsoDate(iso) ? iso : undefined;
}

export function addMonths(iso: string, months: number): string {
  const [y, m] = parts(iso);
  const index = y * 12 + (m - 1) + months;
  return toIso(Math.floor(index / 12), (index % 12) + 1, 1);
}

export function endOfMonth(iso: string): string {
  const [y, m] = parts(iso);
  return toIso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
}

export const startOfMonth = (iso: string): string => addMonths(iso, 0);

export function quarterOf(iso: string): { from: string; to: string } {
  const [y, m] = parts(iso);
  const first = toIso(y, Math.floor((m - 1) / 3) * 3 + 1, 1);
  return { from: first, to: endOfMonth(addMonths(first, 2)) };
}
