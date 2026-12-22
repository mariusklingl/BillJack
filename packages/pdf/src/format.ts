// Number, date and text formatting of the printed document (`de-DE`). Money goes through
// `formatMoney` of `@billjack/domain` (R-GELD-04); everything here works on integers.

/** `2027-06-14` → `14.06.2027`. */
export function formatDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) throw new RangeError(`not a date: ${isoDate}`);
  return `${match[3]}.${match[2]}.${match[1]}`;
}

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
}

/** Thousandths without unnecessary zeros: `1500` → `1,5`, `3000` → `3`, `-250` → `−0,25`. */
export function formatQuantity(quantityMilli: number): string {
  if (!Number.isSafeInteger(quantityMilli)) throw new RangeError('quantity must be an integer');
  const absolute = Math.abs(quantityMilli);
  const whole = group(Math.trunc(absolute / 1000).toString());
  const fraction = (absolute % 1000).toString().padStart(3, '0').replace(/0+$/u, '');
  return `${quantityMilli < 0 ? '\u2212' : ''}${whole}${fraction ? `,${fraction}` : ''}`;
}

/** Basis points as percent: `750` → `7,5 %`, `1000` → `10 %` (no-break space before the sign). */
export function formatBasisPoints(basisPoints: number): string {
  if (!Number.isSafeInteger(basisPoints)) throw new RangeError('basis points must be an integer');
  const whole = Math.trunc(basisPoints / 100);
  const fraction = (basisPoints % 100).toString().padStart(2, '0').replace(/0+$/u, '');
  return `${whole}${fraction ? `,${fraction}` : ''}\u00a0%`;
}

/** `DE89370400440532013000` or with spaces → `DE89 3704 0044 0532 0130 00`. */
export function formatIban(iban: string): string {
  const compact = iban.replace(/\s+/gu, '').toUpperCase();
  return compact.replace(/(.{4})/gu, '$1 ').trim();
}

const regionNames = new Intl.DisplayNames(['de'], { type: 'region' });

/** The country in capitals and in German – only for countries other than Germany. */
export function foreignCountryLine(code: string | null): string | null {
  if (code === null || code === 'DE') return null;
  let name: string | undefined;
  try {
    name = regionNames.of(code);
  } catch {
    name = undefined;
  }
  return (name ?? code).toLocaleUpperCase('de-DE');
}

/** Only lines with content, in order. */
export function present(lines: readonly (string | null | undefined)[]): string[] {
  return lines.filter((line): line is string => typeof line === 'string' && line.trim() !== '');
}

const BREAK_AFTER = new Set(['/', '-', '_', '.', ',', ';', ':', '?', '&', '=', '+']);
const LONG_WORD = 24;

/**
 * Where a word may be broken when it is too long for a line. react-pdf only breaks between words;
 * its hyphenation hook is the one place that can split a word, so it is used for that and for
 * nothing else: words of 24 characters or more are cut after separators and at the latest every
 * 16 characters, shorter words stay whole (no hyphenation of normal text).
 */
export function wordBreaks(word: string): string[] {
  const characters = [...word];
  if (characters.length < LONG_WORD) return [word];
  const parts: string[] = [];
  let part = '';
  for (const char of characters) {
    part += char;
    if ((BREAK_AFTER.has(char) && part.length >= 4) || part.length >= 16) {
      parts.push(part);
      part = '';
    }
  }
  if (part) parts.push(part);
  return parts;
}
