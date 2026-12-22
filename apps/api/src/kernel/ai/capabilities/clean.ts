// Checks for what a model wrote – the same as for user input (docs/security.md §10): length,
// characters, real dates, integer amounts. `undefined` means "not acceptable" and discards the
// whole answer; `null` means "not there" or "not plausible" and drops only the field.
import { z } from 'zod';

const CONTROL = /\p{Cc}/u;
const CONTROL_EXCEPT_LINES = /[^\P{Cc}\n\t]/u;

/** Highest amount taken from a model: 10 million euros (in cents). */
export const MAX_AI_AMOUNT_CENTS = 1_000_000_000;

/** One line: white space collapsed; control characters or too long → `undefined`. */
export function cleanLine(value: string | null, max: number): string | null | undefined {
  if (value === null) return null;
  const line = value.replace(/\s+/gu, ' ').trim();
  if (line === '') return null;
  if (CONTROL.test(line) || line.length > max) return undefined;
  return line;
}

/** Several lines: Windows line ends unified; other control characters or too long → `undefined`. */
export function cleanText(value: string, max: number): string | undefined {
  const text = value.replace(/\r\n?/gu, '\n').trim();
  if (CONTROL_EXCEPT_LINES.test(text) || text.length > max) return undefined;
  return text;
}

const isoDate = z.iso.date();

function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** A real date between 2000-01-01 and one year after `today`; anything else → `null`. */
export function plausibleDate(value: string | null, today: string): string | null {
  if (value === null) return null;
  const day = value.trim();
  if (!isoDate.safeParse(day).success) return null;
  if (day < '2000-01-01' || day > addDays(today, 366)) return null;
  return day;
}

/** A positive integer amount up to the limit; anything else → `null`. */
export function plausibleCents(value: number | null): number | null {
  if (value === null || !Number.isSafeInteger(value)) return null;
  return value >= 1 && value <= MAX_AI_AMOUNT_CENTS ? value : null;
}

/** One line for the instructions: categories and other names never break the prompt's lines. */
export function promptLine(value: string): string {
  return value
    .replace(/\p{Cc}+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim()
    .slice(0, 200);
}
