// Values of an e-invoice as text → checked values. Nothing here guesses: a value in an unexpected
// form is `null`, never "corrected".
import { isIsoDate } from '../../shared/iso-date.ts';
import { xmlAmountToCents } from '../write/amounts.ts';

/** A monetary amount (`1234.50`, `-3`, at most two decimals) in cents; else `null`. */
export function amountCents(text: string | null): number | null {
  if (text === null) return null;
  const cents = xmlAmountToCents(text.startsWith('+') ? text.slice(1) : text);
  return cents !== null && Number.isSafeInteger(cents) ? cents : null;
}

/** A percentage (`19`, `7.00`, `0`) in basis points; more than two significant decimals → `null`. */
export function percentToBp(text: string | null): number | null {
  if (text === null) return null;
  const match = /^(\d{1,3})(?:\.(\d{1,4}))?$/u.exec(text.trim());
  if (!match?.[1]) return null;
  const decimals = (match[2] ?? '').padEnd(4, '0');
  if (decimals.slice(2) !== '00') return null;
  const bp = Number(match[1]) * 100 + Number(decimals.slice(0, 2));
  return bp <= 10_000 ? bp : null;
}

/** `YYYY-MM-DD` (UBL), or `YYYYMMDD` with format `102` (CII); `null` for anything else. */
export function isoDateOf(text: string | null, format: string | null = null): string | null {
  if (text === null) return null;
  const value = text.trim();
  if (format === null || format === '') {
    if (isIsoDate(value)) return value;
    if (/^\d{8}$/u.test(value)) return isoDateOf(value, '102');
    return null;
  }
  if (format !== '102' || !/^\d{8}$/u.test(value)) return null;
  const iso = `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
  return isIsoDate(iso) ? iso : null;
}

/**
 * A text from the file as it may be kept: control characters and line breaks become spaces,
 * white space is collapsed, at most `max` characters; `null` when nothing is left.
 */
export function cleanText(text: string | null, max: number): string | null {
  if (text === null) return null;
  const clean = text
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (clean === '') return null;
  return clean.length > max ? clean.slice(0, max).trimEnd() : clean;
}

/** An IBAN as written (spaces removed, upper case) when it has the form of one; else `null`. */
export function ibanOf(text: string | null): string | null {
  if (text === null) return null;
  const value = text.replace(/\s+/gu, '').toUpperCase();
  return /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/u.test(value) ? value : null;
}

/** An ISO 4217 code; else `null`. */
export function currencyOf(text: string | null): string | null {
  if (text === null) return null;
  const value = text.trim().toUpperCase();
  return /^[A-Z]{3}$/u.test(value) ? value : null;
}
