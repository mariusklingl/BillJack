import { parseMoney } from '@billjack/domain';
import { formatMoney } from './format.ts';

/** Cents as `1.234,56` – the amount alone, the currency is shown beside the field. */
export function formatAmount(cents: number): string {
  const full = formatMoney(cents);
  // `formatMoney` ends with a no-break space and the currency symbol.
  return full.slice(0, full.lastIndexOf('\u00a0'));
}

/** Characters a user may type into an amount field. */
export function filterAmountInput(text: string, allowNegative: boolean): string {
  const allowed = allowNegative ? /[^\d.,\s\-\u2212€]/gu : /[^\d.,\s€]/gu;
  return text.replace(allowed, '');
}

/**
 * Reads what was typed: `1.234,56`, `1234,5`, `,5`, `39.9` (a lone dot with one or two digits after
 * it is a decimal separator while typing), with or without `€`. `null` for an empty text,
 * `undefined` for text that cannot be read as an amount.
 */
export function readAmount(text: string, allowNegative: boolean): number | null | undefined {
  let value = text.trim().replace(/[\u00a0\u202f]/gu, ' ');
  if (value === '' || value === '-' || value === '\u2212') return null;
  value = value.replace(/\s*(€|EUR)$/u, '');
  // ",5" → "0,5"; "-,5" → "-0,5"
  value = value.replace(/^([-\u2212]?)\s*,/u, '$10,');
  // "39.9" / "1234.50" (one dot, one or two digits after it, nothing grouped before) → comma
  if (/^[-\u2212]?\s*\d+\.\d{1,2}$/u.test(value)) value = value.replace('.', ',');
  const cents = parseMoney(value);
  if (cents === null) return undefined;
  if (cents < 0 && !allowNegative) return undefined;
  return cents;
}
