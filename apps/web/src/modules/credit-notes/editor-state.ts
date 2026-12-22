// The editor of a partial correction as plain data: one row per item of the invoice – included
// or not, the quantity as typed, the price in cents – and the content the server stores. The
// amounts and the effect come from `packages/domain` (the same functions the server uses).
import type {
  CorrectionDraftContent,
  CorrectionEffect,
  CorrectionSource,
  Invoice,
} from '@billjack/contracts';
import {
  correctionEffect,
  partialCorrectionOf,
  type CorrectionCalculation,
} from '@billjack/domain';

export type CorrectionRow = {
  readonly position: number;
  readonly include: boolean;
  /** As typed, e.g. "1,5". */
  readonly quantity: string;
  readonly unitPriceCents: number | null;
};

export type CorrectionForm = {
  readonly reason: string;
  readonly invoiceDate: string | null;
  readonly rows: readonly CorrectionRow[];
};

/** "1,5" → 1500 (thousandths). Only a comma separates the decimals. */
export function parseQuantity(text: string): number | null {
  const match = /^(\d{1,9})(?:,(\d{1,3}))?$/.exec(text.trim());
  if (!match) return null;
  const [, whole = '', fraction = ''] = match;
  return Number(whole) * 1000 + Number(fraction.padEnd(3, '0'));
}

/** 1500 → "1,5". */
export function quantityText(quantityMilli: number): string {
  const whole = Math.trunc(quantityMilli / 1000);
  const fraction = String(quantityMilli % 1000)
    .padStart(3, '0')
    .replace(/0+$/u, '');
  return fraction ? `${String(whole)},${fraction}` : String(whole);
}

/** The form of a stored draft: every item of the invoice, ticked when the draft names it. */
export function formOf(correction: Invoice, source: CorrectionSource): CorrectionForm {
  const chosen = new Map(correction.items.map((item) => [item.position, item]));
  return {
    reason: correction.correction?.reason ?? '',
    invoiceDate: correction.invoiceDate,
    rows: source.items.map((item) => {
      const line = chosen.get(item.position);
      return {
        position: item.position,
        include: line !== undefined,
        quantity: quantityText(line ? -line.quantityMilli : item.quantityMilli),
        unitPriceCents: line ? line.unitPriceCents : item.unitPriceCents,
      };
    }),
  };
}

/** What the server stores; a quantity that cannot be read is left out (the field shows why). */
export function contentOf(form: CorrectionForm, correction: Invoice): CorrectionDraftContent {
  return {
    reason: form.reason.trim() === '' ? null : form.reason.trim(),
    invoiceDate: form.invoiceDate,
    subject: correction.subject,
    headerText: correction.headerText,
    footerText: correction.footerText,
    items: form.rows.flatMap((row) => {
      const quantityMilli = parseQuantity(row.quantity);
      return row.include && quantityMilli !== null && quantityMilli > 0 && row.unitPriceCents
        ? [{ position: row.position, quantityMilli, unitPriceCents: row.unitPriceCents }]
        : [];
    }),
  };
}

export type Preview = {
  readonly calculation: CorrectionCalculation | null;
  /** `null` while the selection passes a limit or credits nothing. */
  readonly effect: CorrectionEffect | null;
  readonly fullyCredited: boolean;
};

/** R-KOR-04, R-KOR-05: what the selection credits and what it does to the invoice. */
export function previewOf(source: CorrectionSource, content: CorrectionDraftContent): Preview {
  const result = partialCorrectionOf(source, content.items);
  const calculation = result.calculation;
  if (!result.ok || !calculation || calculation.creditedCents <= 0) {
    return { calculation, effect: null, fullyCredited: false };
  }
  const effect = correctionEffect({
    invoiceGrossCents: source.grossCents,
    invoiceOpenCents: source.openCents,
    creditedBeforeCents: source.creditedCents,
    creditedCents: calculation.creditedCents,
  });
  return { calculation, effect, fullyCredited: effect.invoiceStatusAfter === 'cancelled' };
}
