// Number formats of number ranges (R-NUM-03): `RE-%YYYY-%NUMBER` → `RE-2027-682`.
// Pure functions; the date comes from the caller (`ctx.clock.today()`).
import { isIsoDate } from '../shared/iso-date.ts';

/** Variables a format may contain. `%NUMBER` is required (exactly once). */
export const NUMBER_FORMAT_VARIABLES = [
  '%NUMBER',
  '%YYYY',
  '%YY',
  '%MM',
  '%M',
  '%DD',
  '%D',
] as const;

// Longest names first, so `%YYYY` is not read as `%YY` followed by `YY`.
const VARIABLE = /%(NUMBER|YYYY|YY|MM|M|DD|D)/gu;
const MAX_FORMAT_LENGTH = 60;

export type NumberFormatProblem =
  | 'EMPTY'
  | 'TOO_LONG'
  | 'NUMBER_MISSING'
  | 'NUMBER_REPEATED'
  | 'UNKNOWN_VARIABLE'
  | 'CONTROL_CHARACTER';

/** Checks a format before it is stored. Returns the problem, or `null` when it is valid. */
export function validateNumberFormat(format: string): NumberFormatProblem | null {
  if (format.length === 0) return 'EMPTY';
  if (format.length > MAX_FORMAT_LENGTH) return 'TOO_LONG';
  // eslint-disable-next-line no-control-regex -- the point is to find control characters
  if (/[\u0000-\u001f\u007f]/u.test(format)) return 'CONTROL_CHARACTER';
  const numberCount = format.split('%NUMBER').length - 1;
  if (numberCount === 0) return 'NUMBER_MISSING';
  if (numberCount > 1) return 'NUMBER_REPEATED';
  if (format.replace(VARIABLE, '').includes('%')) return 'UNKNOWN_VARIABLE';
  return null;
}

/**
 * Resolves a format for a number and a business date (`YYYY-MM-DD`). Counters do not reset
 * at the turn of the year (R-NUM-03); the date only fills the date variables.
 */
export function formatNumber(format: string, value: number, date: string): string {
  const problem = validateNumberFormat(format);
  if (problem) throw new RangeError(`Invalid number format (${problem})`);
  if (!Number.isSafeInteger(value) || value < 1) {
    throw new RangeError('value must be a positive integer');
  }
  if (!isIsoDate(date)) throw new RangeError('date must be YYYY-MM-DD');
  const [year = '', month = '', day = ''] = date.split('-');
  const replacements: Record<string, string> = {
    NUMBER: String(value),
    YYYY: year,
    YY: year.slice(-2),
    MM: month,
    M: String(Number(month)),
    DD: day,
    D: String(Number(day)),
  };
  return format.replace(VARIABLE, (_match, name: string) => replacements[name] ?? '');
}
