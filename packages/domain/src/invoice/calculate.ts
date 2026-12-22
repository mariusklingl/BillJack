// Amounts of an invoice (R-GELD-02, R-GELD-03, R-KU-01). Everything is an integer in cents;
// quantities are thousandths. Every line is rounded once, the totals are sums of rounded lines –
// nothing is ever calculated back from a total.
import type { Cents, Discount, TaxCode, TaxRegime } from '@billjack/contracts';
import {
  addCents,
  divideRoundHalfUp,
  multiplyByQuantity,
  type QuantityMilli,
} from '../money/money.ts';

/** What the calculation needs of a line item. */
export interface CalculationItem {
  readonly quantityMilli: QuantityMilli;
  readonly unitPriceCents: Cents;
  readonly discount: Discount | null;
}

export interface CalculatedItem {
  /** Quantity × unit price, rounded to cents (R-GELD-02), before the discount. */
  readonly amountCents: Cents;
  readonly discountCents: Cents;
  readonly taxCode: TaxCode;
  readonly taxRateBp: number;
  readonly netCents: Cents;
  readonly taxCents: Cents;
  readonly grossCents: Cents;
}

export interface InvoiceCalculation {
  readonly items: CalculatedItem[];
  /** Sum of the items after their own discounts, before the total discount. */
  readonly subtotalCents: Cents;
  readonly totalDiscountCents: Cents;
  readonly netCents: Cents;
  readonly taxCents: Cents;
  readonly grossCents: Cents;
}

/** Standard taxation is prepared in the data model, but there is no tax path yet (SET-02). */
export class TaxRegimeNotSupportedError extends Error {
  readonly code = 'TAX_REGIME_NOT_SUPPORTED';
  constructor() {
    super('Standard taxation is not available yet');
    this.name = 'TaxRegimeNotSupportedError';
  }
}

const BASIS_POINTS = 10_000n;

/**
 * What a discount takes off an amount: a share in basis points, rounded commercially, or a fixed
 * amount in cents. A share follows the sign of the amount; a fixed amount always reduces.
 */
export function discountCents(amountCents: Cents, discount: Discount | null): Cents {
  if (discount === null) return 0;
  if (discount.type === 'amount') return discount.cents;
  return Number(
    divideRoundHalfUp(BigInt(amountCents) * BigInt(discount.basisPoints), BASIS_POINTS),
  );
}

/**
 * Calculates every line and the totals. `small_business` – and a draft without a tax status
 * (`null`) – use the tax code `KU19`: no tax, net = gross (R-KU-01). `standard` throws: half a
 * tax path is worse than none.
 */
export function calculateInvoice(
  items: readonly CalculationItem[],
  totalDiscount: Discount | null,
  taxMode: TaxRegime | null,
): InvoiceCalculation {
  if (taxMode === 'standard') throw new TaxRegimeNotSupportedError();
  const calculated = items.map((item): CalculatedItem => {
    const amountCents = multiplyByQuantity(item.unitPriceCents, item.quantityMilli);
    const itemDiscountCents = discountCents(amountCents, item.discount);
    const netCents = addCents(amountCents, -itemDiscountCents);
    return {
      amountCents,
      discountCents: itemDiscountCents,
      taxCode: 'KU19',
      taxRateBp: 0,
      netCents,
      taxCents: 0,
      grossCents: netCents,
    };
  });
  const subtotalCents = addCents(...calculated.map((item) => item.netCents));
  const totalDiscountCents = discountCents(subtotalCents, totalDiscount);
  const netCents = addCents(subtotalCents, -totalDiscountCents);
  return {
    items: calculated,
    subtotalCents,
    totalDiscountCents,
    netCents,
    taxCents: 0,
    grossCents: netCents,
  };
}
