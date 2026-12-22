// Money arithmetic in integer cents (R-GELD-01…04). No floats anywhere: amounts are
// integers, products with quantities are computed as BigInt and rounded once.
import type { Cents } from '@billjack/contracts';

/** Quantities are fixed-point numbers with three decimals: `1.5` hours = `1500`. */
export type QuantityMilli = number;

const MINUS_SIGN = '\u2212';
const NO_BREAK_SPACE = '\u00a0';

function assertCents(value: number, name = 'amount'): void {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`${name} must be a safe integer number of cents`);
  }
}

function toSafeCents(value: bigint): Cents {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Result exceeds the safe integer range');
  }
  return Number(value);
}

/** Sum of amounts in cents (R-GELD-03). Throws instead of losing precision. */
export function addCents(...amounts: readonly Cents[]): Cents {
  let sum = 0n;
  for (const amount of amounts) {
    assertCents(amount);
    sum += BigInt(amount);
  }
  return toSafeCents(sum);
}

/**
 * Divides and rounds half away from zero ("kaufmännisch runden"): 0.5 → 1, −0.5 → −1.
 * `denominator` must be positive.
 */
export function divideRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new RangeError('denominator must be positive');
  const negative = numerator < 0n;
  const absolute = negative ? -numerator : numerator;
  const quotient = (absolute * 2n + denominator) / (denominator * 2n);
  return negative ? -quotient : quotient;
}

/**
 * Line amount = quantity × unit price, rounded commercially to whole cents (R-GELD-02).
 * The quantity is given in thousandths (`QuantityMilli`).
 */
export function multiplyByQuantity(unitCents: Cents, quantityMilli: QuantityMilli): Cents {
  assertCents(unitCents, 'unitCents');
  if (!Number.isSafeInteger(quantityMilli)) {
    throw new RangeError('quantityMilli must be a safe integer (thousandths)');
  }
  return toSafeCents(divideRoundHalfUp(BigInt(unitCents) * BigInt(quantityMilli), 1000n));
}

/**
 * Splits `totalCents` by integer weights without losing or inventing a cent: every part is
 * rounded down, the remaining cents go to the parts with the largest remainders (ties: the
 * earlier part). The parts always add up to the total.
 */
export function allocateCents(totalCents: Cents, weights: readonly number[]): Cents[] {
  assertCents(totalCents, 'totalCents');
  if (weights.length === 0) throw new RangeError('weights must not be empty');
  for (const weight of weights) {
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw new RangeError('weights must be non-negative safe integers');
    }
  }
  const weightSum = weights.reduce((sum, weight) => sum + BigInt(weight), 0n);
  if (weightSum === 0n) throw new RangeError('weights must not all be zero');

  const negative = totalCents < 0;
  const total = BigInt(Math.abs(totalCents));
  const parts = weights.map((weight, index) => {
    const exact = total * BigInt(weight);
    return { index, base: exact / weightSum, remainder: exact % weightSum };
  });
  let rest = total - parts.reduce((sum, part) => sum + part.base, 0n);
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? a.index - b.index : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of byRemainder) {
    if (rest === 0n) break;
    part.base += 1n;
    rest -= 1n;
  }
  return parts.map((part) => toSafeCents(negative ? -part.base : part.base));
}

/** Splits an amount into `count` parts that differ by at most one cent. */
export function splitCents(totalCents: Cents, count: number): Cents[] {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError('count must be >= 1');
  return allocateCents(
    totalCents,
    Array.from({ length: count }, () => 1),
  );
}

// Accepted input: optional sign (`-` or the real minus sign), digits with optional
// thousands dots in correct groups, optional comma with one or two decimals, optional `€`.
const MONEY_INPUT =
  /^(?<sign>[-\u2212])?\s*(?<integer>\d{1,3}(?:\.\d{3})+|\d+)(?:,(?<fraction>\d{1,2}))?\s*(?:€|EUR)?$/u;

/**
 * Parses a German money input (`1.234,56`, `1234,5`, `-12`, `−0,99 €`) into cents
 * (R-GELD-01). Returns `null` for anything ambiguous, such as `1,234.56` or `1,234`.
 */
export function parseMoney(input: string): Cents | null {
  const match = MONEY_INPUT.exec(input.trim().replace(/[\u00a0\u202f]/gu, ' '));
  if (!match?.groups) return null;
  const { sign, integer = '', fraction = '' } = match.groups;
  const cents = BigInt(integer.replaceAll('.', '')) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  const value = Number(cents);
  return sign && value !== 0 ? -value : value;
}

/**
 * Formats cents for display in `de-DE` (R-GELD-04): `1.234,56 €`, `−1.234,56 €`.
 * Uses the real minus sign and a no-break space before the currency symbol.
 */
export function formatMoney(cents: Cents, currency = 'EUR'): string {
  assertCents(cents);
  const absolute = Math.abs(cents);
  const euros = Math.trunc(absolute / 100).toString();
  const rest = (absolute % 100).toString().padStart(2, '0');
  const grouped = euros.replace(/\B(?=(\d{3})+(?!\d))/gu, '.');
  const symbol = currency === 'EUR' ? '€' : currency;
  return `${cents < 0 ? MINUS_SIGN : ''}${grouped},${rest}${NO_BREAK_SPACE}${symbol}`;
}
