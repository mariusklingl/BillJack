import { describe, expect, it } from 'vitest';
import { calculateInvoice, TaxRegimeNotSupportedError, type CalculationItem } from './calculate.ts';

const item = (
  quantityMilli: number,
  unitPriceCents: number,
  discount: CalculationItem['discount'] = null,
): CalculationItem => ({ quantityMilli, unitPriceCents, discount });

const one = (line: CalculationItem) => calculateInvoice([line], null, 'small_business');

describe('calculateInvoice', () => {
  it('R-GELD-02: quantity × unit price, rounded commercially once per line', () => {
    expect(one(item(3000, 3333)).grossCents).toBe(9999);
    expect(one(item(1500, 8500)).grossCents).toBe(12750);
    expect(one(item(333, 10000)).grossCents).toBe(3330);
    // 0,005 € rounds away from zero, also for a deduction line.
    expect(one(item(500, 1)).grossCents).toBe(1);
    expect(one(item(500, -1)).grossCents).toBe(-1);
  });

  it('R-GELD-02: the line discount comes after the line amount (7,5 % of 199,99 € = 15,00 €)', () => {
    const result = one(item(1000, 19999, { type: 'percent', basisPoints: 750 }));
    expect(result.items[0]).toMatchObject({ amountCents: 19999, discountCents: 1500 });
    expect(result.grossCents).toBe(18499);
    const fixed = one(item(2000, 5000, { type: 'amount', cents: 1250 }));
    expect(fixed.items[0]).toMatchObject({ amountCents: 10000, discountCents: 1250 });
    expect(fixed.grossCents).toBe(8750);
  });

  it('R-GELD-03: the total discount applies to the sum of the discounted lines', () => {
    const result = calculateInvoice(
      [item(1000, 19999, { type: 'percent', basisPoints: 750 }), item(2000, 1000)],
      { type: 'percent', basisPoints: 1000 },
      'small_business',
    );
    expect(result.subtotalCents).toBe(18499 + 2000);
    // 10 % of 204,99 € = 20,499 → 20,50 €
    expect(result.totalDiscountCents).toBe(2050);
    expect(result.netCents).toBe(20499 - 2050);
  });

  it('R-GELD-03: lines and discounts add up to the total, to the cent', () => {
    const lines = [
      item(3000, 3333),
      item(1500, 8500, { type: 'percent', basisPoints: 333 }),
      item(333, 10000, { type: 'amount', cents: 30 }),
      item(1000, -500),
    ];
    const result = calculateInvoice(lines, { type: 'amount', cents: 99 }, 'small_business');
    const lineSum = result.items.reduce((sum, line) => sum + line.grossCents, 0);
    const discounts = result.items.reduce((sum, line) => sum + line.discountCents, 0);
    const amounts = result.items.reduce((sum, line) => sum + line.amountCents, 0);
    expect(lineSum).toBe(result.subtotalCents);
    expect(amounts - discounts - result.totalDiscountCents).toBe(result.grossCents);
    expect(result.subtotalCents - result.totalDiscountCents).toBe(result.grossCents);
  });

  it('R-KU-01: small business and a draft without status – KU19, no tax, net = gross', () => {
    for (const mode of ['small_business', null] as const) {
      const result = calculateInvoice([item(1000, 10000)], null, mode);
      expect(result.items[0]).toMatchObject({
        taxCode: 'KU19',
        taxRateBp: 0,
        taxCents: 0,
        netCents: 10000,
        grossCents: 10000,
      });
      expect(result).toMatchObject({ netCents: 10000, taxCents: 0, grossCents: 10000 });
    }
  });

  it('R-KU-01: standard taxation is not available – no half tax path', () => {
    expect(() => calculateInvoice([item(1000, 100)], null, 'standard')).toThrow(
      TaxRegimeNotSupportedError,
    );
  });

  it('an empty invoice is 0', () => {
    expect(calculateInvoice([], null, null)).toMatchObject({
      items: [],
      subtotalCents: 0,
      grossCents: 0,
    });
  });
});
