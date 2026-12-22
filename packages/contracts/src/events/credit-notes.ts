import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import { correctionKindSchema } from '../documents.ts';
import { invoiceStatusSchema } from '../invoices.ts';
import { defineEvent } from './define.ts';

// Events of the corrections module. The correction itself is an invoice row:
// creating, discarding and finalizing it also raise `invoice.draft_created`, `.draft_discarded`
// and `.finalized` (with `kind: 'correction'`), its effect on the invoice `invoice.open_amount_changed`
// and – over the whole amount – `invoice.cancelled`. No event carries names, numbers or texts.

/**
 * A correction was finalized and took effect (R-KOR-05). `creditedCents` is what it credits
 * (> 0); `refundDueCents` what is owed back to the customer – the allocation module allocates the
 * refund to the correction; the EÜR counts that refund, not the correction (R-KOR-06).
 */
export const CorrectionFinalized = defineEvent(
  'correction.finalized',
  1,
  z.object({
    correctionId: idSchema,
    invoiceId: idSchema,
    correctionKind: correctionKindSchema,
    invoiceDate: dateSchema,
    creditedCents: centsSchema,
    invoiceOpenCents: centsSchema,
    invoiceStatus: invoiceStatusSchema,
    refundDueCents: centsSchema,
  }),
);

/** A refund was allocated to the correction or taken back; `refundDueCents` is what is left. */
export const CorrectionRefundChanged = defineEvent(
  'correction.refund_changed',
  1,
  z.object({
    correctionId: idSchema,
    invoiceId: idSchema,
    refundDueCents: centsSchema,
    status: invoiceStatusSchema,
  }),
);
