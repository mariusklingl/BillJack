import { formatMoney } from './format.ts';

/** How the sign of an amount is shown: `auto` only the minus, `always` plus and minus, `none` neither. */
export type MoneySign = 'auto' | 'always' | 'none';

const PLUS_SIGN = '+';

/**
 * Cents as `1.234,56 €` with the sign rule of the screen: bank movements show `+39,99 €` and
 * `−30,31 €` (`always`), documents show only the minus (`auto`), a total without direction
 * shows the absolute value (`none`). Zero never carries a sign.
 */
export function formatMoneySigned(
  cents: number,
  currency = 'EUR',
  sign: MoneySign = 'auto',
): string {
  if (sign === 'none') return formatMoney(Math.abs(cents), currency);
  const text = formatMoney(cents, currency);
  return sign === 'always' && cents > 0 ? `${PLUS_SIGN}${text}` : text;
}
