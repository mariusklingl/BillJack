// Amounts of a correction (R-KOR-03, R-KOR-04, R-GELD-02, R-GELD-03). A correction credits parts
// of a finalized invoice; its amounts are those parts with the opposite sign. Everything is an
// integer in cents, every line is rounded once, totals are sums of rounded lines.
//
// A cancellation takes the stored amounts of the invoice as they are – nothing is calculated
// again, so it reverses the invoice to the cent. A partial correction calculates what a selection
// credits: the item's discount follows the credited share (a percentage as on the invoice, a fixed
// amount in proportion), the total discount likewise. When corrections together credit an item or
// the whole subtotal completely, the last one takes exactly what is left of the discount, so
// rounding never leaves a cent behind or credits one too many.
import type {
  Cents,
  CorrectionItemSelection,
  CorrectionSource,
  CorrectionSourceItem,
  Discount,
} from '@billjack/contracts';
import { addCents, divideRoundHalfUp, multiplyByQuantity } from '../money/money.ts';
import {
  discountCents,
  type CalculatedItem,
  type InvoiceCalculation,
} from '../invoice/calculate.ts';

/** What the calculation needs of an invoice item (`CorrectionSourceItem` fits). */
export type CorrectionBaseItem = Pick<
  CorrectionSourceItem,
  | 'position'
  | 'quantityMilli'
  | 'unitPriceCents'
  | 'discount'
  | 'amountCents'
  | 'netCents'
  | 'creditedAmountCents'
  | 'creditedDiscountCents'
>;

/** What the calculation needs of the invoice (`CorrectionSource` fits). */
export interface CorrectionBase extends Pick<
  CorrectionSource,
  | 'grossCents'
  | 'subtotalCents'
  | 'totalDiscount'
  | 'totalDiscountCents'
  | 'creditedSubtotalCents'
  | 'creditedTotalDiscountCents'
  | 'creditedCents'
> {
  readonly items: readonly CorrectionBaseItem[];
}

/** One line of a correction: the credited part of the invoice item at `position`, negative. */
export interface CorrectionLine extends CalculatedItem {
  readonly position: number;
  /** Negative: the credited quantity. */
  readonly quantityMilli: number;
  /** As credited (positive). */
  readonly unitPriceCents: Cents;
  /** How the discount reads on the correction; `null`: none. */
  readonly discount: Discount | null;
}

/** All amounts ≤ 0, shaped like an invoice calculation so documents print it the same way. */
export interface CorrectionCalculation extends InvoiceCalculation {
  readonly items: CorrectionLine[];
  readonly totalDiscount: Discount | null;
  /** What the correction credits: `−grossCents` (> 0 when anything is credited). */
  readonly creditedCents: Cents;
}

/** A selection the invoice does not allow; `path` points into the draft content. */
export interface CorrectionProblem {
  readonly code:
    | 'items_missing'
    | 'item_unknown'
    | 'item_duplicate'
    | 'item_not_correctable'
    | 'item_quantity_exceeded'
    | 'item_price_exceeded'
    | 'item_already_credited'
    | 'total_exceeded';
  readonly path: string;
}

export interface PartialCorrection {
  /** No problem: the selection may be finalized. */
  readonly ok: boolean;
  /**
   * The amounts as selected – also when a limit is passed, so a draft keeps what was entered and
   * the editor shows it. `null` only when a selection names no item of the invoice or one twice.
   */
  readonly calculation: CorrectionCalculation | null;
  readonly problems: CorrectionProblem[];
}

const clamp = (value: Cents, max: Cents): Cents => Math.min(Math.max(value, 0), Math.max(max, 0));

/** What a discount of an invoice item is in cents (`amount − net`). */
const itemDiscountOf = (item: CorrectionBaseItem): Cents =>
  addCents(item.amountCents, -item.netCents);

/** An item can be credited when it adds to the invoice: positive quantity, price and amount. */
export function isCorrectable(item: CorrectionBaseItem): boolean {
  return item.quantityMilli > 0 && item.unitPriceCents > 0 && item.amountCents > 0;
}

/**
 * The share `part / whole` of a discount: a percentage applies to `part` as on the invoice, a
 * fixed amount in proportion. `closing` (the last of the corrections takes the rest of `whole`)
 * gives exactly `left`. Never below 0 nor above `left`.
 */
function creditedDiscount(input: {
  readonly discount: Discount | null;
  readonly discountCents: Cents;
  readonly part: Cents;
  readonly whole: Cents;
  readonly left: Cents;
  readonly closing: boolean;
}): Cents {
  const { discount, part, whole, left } = input;
  if (input.closing) return clamp(left, left);
  if (discount === null || part <= 0) return 0;
  if (discount.type === 'percent') return clamp(discountCents(part, discount), left);
  if (whole <= 0) return 0;
  return clamp(
    Number(divideRoundHalfUp(BigInt(input.discountCents) * BigInt(part), BigInt(whole))),
    left,
  );
}

/** How a credited discount reads: a percentage stays, a fixed amount is what was credited. */
function discountLabel(discount: Discount | null, credited: Cents): Discount | null {
  if (discount === null) return null;
  if (discount.type === 'percent') return discount;
  return credited >= 1 ? { type: 'amount', cents: credited } : null;
}

const assemble = (
  items: CorrectionLine[],
  totals: Omit<CorrectionCalculation, 'items'>,
): CorrectionCalculation => ({ items, ...totals });

/**
 * R-KOR-03: the cancellation of an invoice – every item with its quantity reversed and the
 * stored amounts negated, the total discount likewise. `null` when something was corrected
 * already (a cancellation reverses the whole invoice, once) or nothing is there to reverse.
 */
export function cancellationOf(base: CorrectionBase): CorrectionCalculation | null {
  if (base.creditedCents !== 0 || base.grossCents <= 0) return null;
  const items = base.items.map((item): CorrectionLine => ({
    position: item.position,
    quantityMilli: -item.quantityMilli,
    unitPriceCents: item.unitPriceCents,
    discount: item.discount,
    amountCents: -item.amountCents,
    // `0 −` rather than `−`: no −0 for "no discount".
    discountCents: 0 - itemDiscountOf(item),
    taxCode: 'KU19',
    taxRateBp: 0,
    netCents: -item.netCents,
    taxCents: 0,
    grossCents: -item.netCents,
  }));
  return assemble(items, {
    subtotalCents: -base.subtotalCents,
    totalDiscount: base.totalDiscount,
    totalDiscountCents: 0 - base.totalDiscountCents,
    netCents: -base.grossCents,
    taxCents: 0,
    grossCents: -base.grossCents,
    creditedCents: base.grossCents,
  });
}

/**
 * R-KOR-04: what a partial correction credits. Each selected item: quantity and unit price at
 * most those of the invoice item, together with earlier corrections at most its amount. All
 * corrections together credit at most the invoice total. Problems carry the path of the field.
 */
export function partialCorrectionOf(
  base: CorrectionBase,
  selections: readonly CorrectionItemSelection[],
): PartialCorrection {
  const problems: CorrectionProblem[] = [];
  const byPosition = new Map(base.items.map((item) => [item.position, item]));
  const seen = new Set<number>();
  const lines: CorrectionLine[] = [];
  let unknown = false;

  selections.forEach((selection, index) => {
    const at = (field: string) => `items.${String(index)}.${field}`;
    const item = byPosition.get(selection.position);
    if (!item || seen.has(selection.position)) {
      unknown = true;
      problems.push({ code: item ? 'item_duplicate' : 'item_unknown', path: at('position') });
      return;
    }
    seen.add(selection.position);
    const amountCents = multiplyByQuantity(selection.unitPriceCents, selection.quantityMilli);
    const creditedAmount = addCents(item.creditedAmountCents, amountCents);
    if (!isCorrectable(item)) {
      problems.push({ code: 'item_not_correctable', path: at('position') });
    } else if (selection.quantityMilli > item.quantityMilli) {
      problems.push({ code: 'item_quantity_exceeded', path: at('quantityMilli') });
    } else if (selection.unitPriceCents > item.unitPriceCents) {
      problems.push({ code: 'item_price_exceeded', path: at('unitPriceCents') });
    } else if (creditedAmount > item.amountCents) {
      problems.push({ code: 'item_already_credited', path: at('quantityMilli') });
    }
    const itemDiscount = itemDiscountOf(item);
    const discount = creditedDiscount({
      discount: item.discount,
      discountCents: itemDiscount,
      part: amountCents,
      whole: item.amountCents,
      left: addCents(itemDiscount, -item.creditedDiscountCents),
      closing: creditedAmount === item.amountCents,
    });
    const netCents = addCents(amountCents, -discount);
    lines.push({
      position: item.position,
      quantityMilli: -selection.quantityMilli,
      unitPriceCents: selection.unitPriceCents,
      discount: discountLabel(item.discount, discount),
      amountCents: -amountCents,
      discountCents: -discount,
      taxCode: 'KU19',
      taxRateBp: 0,
      netCents: -netCents,
      taxCents: 0,
      grossCents: -netCents,
    });
  });
  if (unknown) return { ok: false, calculation: null, problems };

  const subtotal = addCents(0, ...lines.map((line) => -line.netCents));
  const totalDiscount = creditedDiscount({
    discount: base.totalDiscount,
    discountCents: base.totalDiscountCents,
    part: subtotal,
    whole: base.subtotalCents,
    left: addCents(base.totalDiscountCents, -base.creditedTotalDiscountCents),
    closing: addCents(base.creditedSubtotalCents, subtotal) === base.subtotalCents,
  });
  const credited = addCents(subtotal, -totalDiscount);
  if (problems.length === 0) {
    if (lines.length === 0 || credited <= 0)
      problems.push({ code: 'items_missing', path: 'items' });
    else if (credited > addCents(base.grossCents, -base.creditedCents)) {
      problems.push({ code: 'total_exceeded', path: 'items' });
    }
  }
  return {
    ok: problems.length === 0,
    problems,
    calculation: assemble(lines, {
      subtotalCents: -subtotal,
      totalDiscount: discountLabel(base.totalDiscount, totalDiscount),
      totalDiscountCents: -totalDiscount,
      netCents: -credited,
      taxCents: 0,
      grossCents: -credited,
      creditedCents: credited,
    }),
  };
}

/**
 * What a new partial correction starts from ("Positionen übernehmen und kürzen", SCR-25): every
 * correctable item no earlier correction touched, with its whole quantity and unit price.
 */
export function fullSelection(base: CorrectionBase): CorrectionItemSelection[] {
  return base.items
    .filter((item) => isCorrectable(item) && item.creditedAmountCents === 0)
    .map((item) => ({
      position: item.position,
      quantityMilli: item.quantityMilli,
      unitPriceCents: item.unitPriceCents,
    }));
}
