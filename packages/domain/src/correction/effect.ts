// What a correction does to the open amounts (R-KOR-05, R-KOR-03, R-RE-07). Pure arithmetic in
// cents; the caller holds the lock of the invoice while it uses the result.
import type { Cents, CorrectionEffect, InvoiceStatus } from '@billjack/contracts';
import { addCents } from '../money/money.ts';
import { invoiceStatus } from '../invoice/dates.ts';

export interface CorrectionEffectInput {
  readonly invoiceGrossCents: Cents;
  readonly invoiceOpenCents: Cents;
  /** What finalized corrections credited before this one (≥ 0). */
  readonly creditedBeforeCents: Cents;
  /** What this correction credits (> 0). */
  readonly creditedCents: Cents;
}

/**
 * R-KOR-05: the correction first lowers the open amount of the invoice; what it credits beyond
 * that was paid already and is owed back (`refundDueCents`). An invoice whose whole amount is
 * corrected is `cancelled` (R-KOR-03); otherwise its status follows what corrections left of it.
 */
export function correctionEffect(input: CorrectionEffectInput): CorrectionEffect {
  const { invoiceGrossCents: gross, invoiceOpenCents: open, creditedCents: credited } = input;
  if (credited <= 0) throw new RangeError('A correction credits more than 0');
  const creditedTotal = addCents(input.creditedBeforeCents, credited);
  if (creditedTotal > gross) throw new RangeError('Corrections exceed the invoice total');
  const lowered = Math.min(open, credited);
  const openAfter = addCents(open, -lowered);
  return {
    creditedCents: credited,
    invoiceOpenBeforeCents: open,
    invoiceOpenAfterCents: openAfter,
    invoiceStatusAfter: correctedInvoiceStatus({
      grossCents: gross,
      creditedCents: creditedTotal,
      openCents: openAfter,
    }),
    refundDueCents: addCents(credited, -lowered),
  };
}

/**
 * The status of an invoice after corrections (R-RE-07, R-KOR-03): fully corrected → `cancelled`;
 * else as an invoice over what corrections left of it – nothing paid of that → `open`, the open
 * amount at 0 → `paid`, in between → `partially_paid`.
 */
export function correctedInvoiceStatus(input: {
  readonly grossCents: Cents;
  readonly creditedCents: Cents;
  readonly openCents: Cents;
}): Exclude<InvoiceStatus, 'draft'> {
  return invoiceStatus({
    grossCents: addCents(input.grossCents, -input.creditedCents),
    openCents: input.openCents,
    cancelled: input.creditedCents > 0 && input.creditedCents === input.grossCents,
  });
}

/**
 * The status of a finalized correction from what is still owed back: nothing → `paid`
 * (settled), all of it → `open`, a part → `partially_paid`. Its open amount is the negative of
 * `refundDueCents`.
 */
export function correctionStatus(input: {
  readonly creditedCents: Cents;
  readonly refundDueCents: Cents;
}): Exclude<InvoiceStatus, 'draft' | 'cancelled'> {
  if (input.refundDueCents === 0) return 'paid';
  if (input.refundDueCents === input.creditedCents) return 'open';
  return 'partially_paid';
}
