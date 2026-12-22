// The amounts of a receipt (R-BEL-01, R-BEL-10): the total is the sum of the items, the private
// part of an item is a percentage of it, rounded commercially. Integer cents only.
import type { Cents } from '@billjack/contracts';
import { addCents, divideRoundHalfUp } from '../money/money.ts';

/** R-BEL-01: the amount of a receipt is the sum of its items; an item without amount counts 0. */
export function receiptTotal(items: readonly { readonly amountCents: Cents | null }[]): Cents {
  return addCents(...items.map((item) => item.amountCents ?? 0));
}

/**
 * R-BEL-10: the private part of an amount – `privateSharePct` percent of it, rounded
 * commercially to whole cents (30 % of 49,90 € = 14,97 €).
 */
export function privateCents(amountCents: Cents, privateSharePct: number): Cents {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new RangeError('amountCents must be a non-negative safe integer');
  }
  if (!Number.isInteger(privateSharePct) || privateSharePct < 0 || privateSharePct > 100) {
    throw new RangeError('privateSharePct must be an integer from 0 to 100');
  }
  return Number(divideRoundHalfUp(BigInt(amountCents) * BigInt(privateSharePct), 100n));
}
