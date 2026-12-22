// Number and text formatting of the sheet (`de-DE`) – the same results as the PDF
// (`packages/pdf/src/format.ts`; read, not imported). Money goes through `ui/format`.

function group(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
}

/** Thousandths without unnecessary zeros: `1500` → `1,5`, `3000` → `3`, `-250` → `−0,25`. */
export function formatQuantity(quantityMilli: number): string {
  const absolute = Math.abs(quantityMilli);
  const whole = group(Math.trunc(absolute / 1000).toString());
  const fraction = (absolute % 1000).toString().padStart(3, '0').replace(/0+$/u, '');
  return `${quantityMilli < 0 ? '\u2212' : ''}${whole}${fraction ? `,${fraction}` : ''}`;
}

/** Basis points as percent: `750` → `7,5 %` (no-break space before the sign). */
export function formatBasisPoints(basisPoints: number): string {
  const whole = Math.trunc(basisPoints / 100);
  const fraction = (basisPoints % 100).toString().padStart(2, '0').replace(/0+$/u, '');
  return `${whole}${fraction ? `,${fraction}` : ''}\u00a0%`;
}

/** `DE89370400440532013000` → `DE89 3704 0044 0532 0130 00`. */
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
