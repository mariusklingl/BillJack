import { describe, expect, it } from 'vitest';
import {
  cancellationOf,
  fullSelection,
  partialCorrectionOf,
  type CorrectionBase,
  type CorrectionBaseItem,
  type CorrectionCalculation,
  type PartialCorrection,
} from './calculate.ts';

/** The calculation of an accepted selection; fails the test otherwise. */
function accepted(result: PartialCorrection): CorrectionCalculation {
  if (!result.ok || !result.calculation) throw new Error(JSON.stringify(result.problems));
  return result.calculation;
}

// An invented invoice of 275,50 €:
//   1  Website-Pflege   3 Std. × 85,00 € = 255,00 € − 10,00 € Rabatt     = 245,00 €
//   2  Hosting          1,5 × 33,33 €   =  50,00 € − 10 % (5,00 €)      =  45,00 €
//   3  Gutschrift alt   1 × −20,00 €    = −20,00 €                       = −20,00 €
//   Zwischensumme 270,00 € − 5 % Gesamtrabatt (13,50 €) = 256,50 €
const items: CorrectionBaseItem[] = [
  {
    position: 1,
    quantityMilli: 3000,
    unitPriceCents: 8500,
    discount: { type: 'amount', cents: 1000 },
    amountCents: 25500,
    netCents: 24500,
    creditedAmountCents: 0,
    creditedDiscountCents: 0,
  },
  {
    position: 2,
    quantityMilli: 1500,
    unitPriceCents: 3333,
    discount: { type: 'percent', basisPoints: 1000 },
    amountCents: 5000,
    netCents: 4500,
    creditedAmountCents: 0,
    creditedDiscountCents: 0,
  },
  {
    position: 3,
    quantityMilli: 1000,
    unitPriceCents: -2000,
    discount: null,
    amountCents: -2000,
    netCents: -2000,
    creditedAmountCents: 0,
    creditedDiscountCents: 0,
  },
];

const invoice: CorrectionBase = {
  items,
  subtotalCents: 27000,
  totalDiscount: { type: 'percent', basisPoints: 500 },
  totalDiscountCents: 1350,
  grossCents: 25650,
  creditedSubtotalCents: 0,
  creditedTotalDiscountCents: 0,
  creditedCents: 0,
};

/** The invoice after corrections credited what `calculation` says. */
function after(base: CorrectionBase, calculation: ReturnType<typeof cancellationOf>) {
  if (!calculation) throw new Error('no calculation');
  return {
    ...base,
    items: base.items.map((item) => {
      const line = calculation.items.find((l) => l.position === item.position);
      return line
        ? {
            ...item,
            creditedAmountCents: item.creditedAmountCents - line.amountCents,
            creditedDiscountCents: item.creditedDiscountCents - line.discountCents,
          }
        : item;
    }),
    creditedSubtotalCents: base.creditedSubtotalCents - calculation.subtotalCents,
    creditedTotalDiscountCents: base.creditedTotalDiscountCents - calculation.totalDiscountCents,
    creditedCents: base.creditedCents + calculation.creditedCents,
  };
}

describe('cancellationOf', () => {
  it('R-KOR-03: reverses every item and the total to the cent, deduction lines included', () => {
    const storno = cancellationOf(invoice);
    expect(storno).not.toBeNull();
    expect(storno?.grossCents).toBe(-25650);
    expect(storno?.creditedCents).toBe(25650);
    expect(storno?.subtotalCents).toBe(-27000);
    expect(storno?.totalDiscountCents).toBe(-1350);
    expect(storno?.totalDiscount).toEqual({ type: 'percent', basisPoints: 500 });
    expect(storno?.items.map((line) => [line.position, line.quantityMilli, line.netCents])).toEqual(
      [
        [1, -3000, -24500],
        [2, -1500, -4500],
        [3, -1000, 2000],
      ],
    );
    expect(storno?.items[0]).toMatchObject({
      unitPriceCents: 8500,
      amountCents: -25500,
      discountCents: -1000,
      discount: { type: 'amount', cents: 1000 },
      grossCents: -24500,
      taxCode: 'KU19',
      taxCents: 0,
    });
  });

  it('R-KOR-03, R-KOR-07: is impossible once anything was corrected', () => {
    expect(cancellationOf({ ...invoice, creditedCents: 100 })).toBeNull();
    expect(cancellationOf({ ...invoice, grossCents: 0 })).toBeNull();
  });
});

describe('partialCorrectionOf', () => {
  it('R-KOR-04: credits one of three hours – the fixed discount and the total discount in proportion', () => {
    const result = partialCorrectionOf(invoice, [
      { position: 1, quantityMilli: 1000, unitPriceCents: 8500 },
    ]);
    const calculation = accepted(result);
    // 85,00 € − 10,00 € × 85/255 (3,33 €) = 81,67 €; − 5 % (4,08 €) = 77,59 €
    expect(calculation.items).toEqual([
      expect.objectContaining({
        position: 1,
        quantityMilli: -1000,
        unitPriceCents: 8500,
        amountCents: -8500,
        discount: { type: 'amount', cents: 333 },
        discountCents: -333,
        netCents: -8167,
        grossCents: -8167,
      }),
    ]);
    expect(calculation).toMatchObject({
      subtotalCents: -8167,
      totalDiscount: { type: 'percent', basisPoints: 500 },
      totalDiscountCents: -408,
      grossCents: -7759,
      creditedCents: 7759,
    });
  });

  it('R-KOR-04: credits a lower unit price – the percentage discount as on the invoice', () => {
    const result = partialCorrectionOf(invoice, [
      { position: 2, quantityMilli: 1500, unitPriceCents: 1000 },
    ]);
    expect(accepted(result).items[0]).toMatchObject({
      amountCents: -1500,
      discount: { type: 'percent', basisPoints: 1000 },
      discountCents: -150,
      netCents: -1350,
    });
  });

  it('R-KOR-04: corrections that together credit everything credit exactly the invoice', () => {
    // Items 1 and 2 only: 245,00 € + 45,00 € = 290,00 € − 5 % (14,50 €) = 275,50 €.
    const base: CorrectionBase = {
      ...invoice,
      items: items.slice(0, 2),
      subtotalCents: 29000,
      totalDiscountCents: 1450,
      grossCents: 27550,
    };
    const first = partialCorrectionOf(base, [
      { position: 1, quantityMilli: 1000, unitPriceCents: 8500 },
      { position: 2, quantityMilli: 500, unitPriceCents: 3333 },
    ]);
    const firstCalculation = accepted(first);
    const afterFirst = after(base, firstCalculation);
    const second = partialCorrectionOf(afterFirst, [
      { position: 1, quantityMilli: 2000, unitPriceCents: 8500 },
      { position: 2, quantityMilli: 1000, unitPriceCents: 3333 },
    ]);
    const secondCalculation = accepted(second);
    expect(firstCalculation.creditedCents + secondCalculation.creditedCents).toBe(27550);
    // Item by item every amount and every discount is credited exactly once.
    const afterBoth = after(afterFirst, secondCalculation);
    expect(afterBoth.items[0]).toMatchObject({
      creditedAmountCents: 25500,
      creditedDiscountCents: 1000,
    });
    expect(afterBoth.items[1]).toMatchObject({
      creditedAmountCents: 5000,
      creditedDiscountCents: 500,
    });
    expect(afterBoth.creditedTotalDiscountCents).toBe(1450);
  });

  it('R-KOR-04: with a deduction line, crediting every other item would exceed the total', () => {
    const result = partialCorrectionOf(invoice, fullSelection(invoice));
    expect(result).toMatchObject({
      ok: false,
      problems: [{ code: 'total_exceeded', path: 'items' }],
    });
  });

  it('R-KOR-04: without deduction lines the last correction closes the total discount to the cent', () => {
    // 3 × 33,33 € with 7 % total discount: 99,99 € − 7,00 € = 92,99 €.
    const base: CorrectionBase = {
      items: [
        {
          position: 1,
          quantityMilli: 3000,
          unitPriceCents: 3333,
          discount: null,
          amountCents: 9999,
          netCents: 9999,
          creditedAmountCents: 0,
          creditedDiscountCents: 0,
        },
      ],
      subtotalCents: 9999,
      totalDiscount: { type: 'percent', basisPoints: 700 },
      totalDiscountCents: 700,
      grossCents: 9299,
      creditedSubtotalCents: 0,
      creditedTotalDiscountCents: 0,
      creditedCents: 0,
    };
    const one = { position: 1, quantityMilli: 1000, unitPriceCents: 3333 };
    let state = base;
    let credited = 0;
    for (let i = 0; i < 3; i += 1) {
      const result = partialCorrectionOf(state, [one]);
      const calculation = accepted(result);
      credited += calculation.creditedCents;
      state = after(state, calculation);
    }
    // 33,33 − 2,33 = 31,00 twice, then the rest: 30,99 – together exactly 92,99 €.
    expect(credited).toBe(9299);
    expect(state.creditedTotalDiscountCents).toBe(700);
  });

  it('R-KOR-04: refuses unknown, doubled, larger and already credited selections', () => {
    const problems = (selections: Parameters<typeof partialCorrectionOf>[1]) => {
      const result = partialCorrectionOf(invoice, selections);
      return result.problems;
    };
    expect(problems([{ position: 9, quantityMilli: 1000, unitPriceCents: 100 }])).toEqual([
      { code: 'item_unknown', path: 'items.0.position' },
    ]);
    expect(
      problems([
        { position: 1, quantityMilli: 1000, unitPriceCents: 100 },
        { position: 1, quantityMilli: 1000, unitPriceCents: 100 },
      ]),
    ).toEqual([{ code: 'item_duplicate', path: 'items.1.position' }]);
    expect(problems([{ position: 1, quantityMilli: 3001, unitPriceCents: 8500 }])).toEqual([
      { code: 'item_quantity_exceeded', path: 'items.0.quantityMilli' },
    ]);
    expect(problems([{ position: 1, quantityMilli: 1000, unitPriceCents: 8501 }])).toEqual([
      { code: 'item_price_exceeded', path: 'items.0.unitPriceCents' },
    ]);
    expect(problems([{ position: 3, quantityMilli: 1000, unitPriceCents: 1 }])).toEqual([
      { code: 'item_not_correctable', path: 'items.0.position' },
    ]);

    const partlyCredited = after(
      invoice,
      cancellationOf({ ...invoice, items: [items[0] as CorrectionBaseItem] }),
    );
    const again = partialCorrectionOf(
      {
        ...partlyCredited,
        creditedCents: 0,
        creditedSubtotalCents: 0,
        creditedTotalDiscountCents: 0,
      },
      [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
    );
    expect(again).toMatchObject({
      ok: false,
      problems: [{ code: 'item_already_credited', path: 'items.0.quantityMilli' }],
    });
  });

  it('R-KOR-04: refuses more than the invoice total left by earlier corrections', () => {
    const result = partialCorrectionOf({ ...invoice, creditedCents: 25000 }, [
      { position: 1, quantityMilli: 1000, unitPriceCents: 8500 },
    ]);
    expect(result).toMatchObject({
      ok: false,
      problems: [{ code: 'total_exceeded', path: 'items' }],
    });
  });

  it('keeps the amounts as selected when a limit is passed, so a draft shows what was entered', () => {
    const result = partialCorrectionOf(invoice, [
      { position: 1, quantityMilli: 4000, unitPriceCents: 8500 },
    ]);
    expect(result.ok).toBe(false);
    expect(result.calculation?.items[0]).toMatchObject({
      quantityMilli: -4000,
      amountCents: -34000,
    });
    const doubled = partialCorrectionOf(invoice, [
      { position: 1, quantityMilli: 1000, unitPriceCents: 100 },
      { position: 1, quantityMilli: 1000, unitPriceCents: 100 },
    ]);
    expect(doubled.calculation).toBeNull();
  });

  it('refuses a selection that credits nothing', () => {
    expect(partialCorrectionOf(invoice, [])).toMatchObject({
      ok: false,
      problems: [{ code: 'items_missing', path: 'items' }],
    });
    // 0,001 × 0,01 € rounds to 0,00 €.
    expect(
      partialCorrectionOf(invoice, [{ position: 1, quantityMilli: 1, unitPriceCents: 1 }]),
    ).toMatchObject({
      ok: false,
      problems: [{ code: 'items_missing', path: 'items' }],
    });
  });
});

describe('fullSelection', () => {
  it('starts from every correctable item no correction touched yet', () => {
    expect(fullSelection(invoice)).toEqual([
      { position: 1, quantityMilli: 3000, unitPriceCents: 8500 },
      { position: 2, quantityMilli: 1500, unitPriceCents: 3333 },
    ]);
    const touched = {
      ...invoice,
      items: [{ ...(items[0] as CorrectionBaseItem), creditedAmountCents: 1 }],
    };
    expect(fullSelection(touched)).toEqual([]);
  });
});
