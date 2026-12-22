// Amounts in the XML: decimals with a dot, read and written without floating point.

/** Cents as a decimal with two places: `-1234` → `"-12.34"`. */
export function centsToXmlAmount(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const absolute = Math.abs(cents);
  return `${sign}${String(Math.trunc(absolute / 100))}.${String(absolute % 100).padStart(2, '0')}`;
}

/** `"12.34"`, `"-0.5"`, `"7"` → cents; `null` for anything else or more than two places. */
export function xmlAmountToCents(value: string | null): number | null {
  if (value === null) return null;
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/u.exec(value.trim());
  if (!match?.[2]) return null;
  const cents = Number(match[2]) * 100 + Number((match[3] ?? '').padEnd(2, '0'));
  return match[1] === '-' ? -cents : cents;
}
