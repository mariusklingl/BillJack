// Amounts of a bank file as text → integer cents, without a float anywhere (R-GELD-01, R-BANK-01).

const DECIMAL = /^(-)?(\d{1,13})(?:\.(\d{1,2}))?$/;

/**
 * `-107.1` → −10710, `250.00` → 25000, `0.31` → 31. A dot as the only separator and at most two
 * decimals; thousands separators, a comma, a plus sign, an exponent or an empty text give `null`.
 */
export function parseDecimalCents(text: string): number | null {
  const match = DECIMAL.exec(text);
  if (!match) return null;
  const [, sign, integer = '', fraction = ''] = match;
  const cents = Number(integer) * 100 + Number(fraction.padEnd(2, '0'));
  return sign && cents !== 0 ? -cents : cents;
}
