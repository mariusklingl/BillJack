import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import {
  receiptDirectionSchema,
  receiptPaymentMethodSchema,
  receiptReverseChargeSchema,
  receiptSourceSchema,
  receiptStatusSchema,
} from '../receipts.ts';
import { defineEvent } from './define.ts';

// Events of the receipts module. Saving a draft raises none (work in progress); creating,
// discarding, finalizing and cancelling do. No event carries names, numbers or texts of a receipt.

export const ReceiptDraftCreated = defineEvent(
  'receipt.draft_created',
  1,
  z.object({
    receiptId: idSchema,
    direction: receiptDirectionSchema,
    source: receiptSourceSchema,
    /** A cancelled receipt was entered again (R-BEL-03). */
    replacesReceiptId: idSchema.nullable(),
  }),
);

export const ReceiptDraftDiscarded = defineEvent(
  'receipt.draft_discarded',
  1,
  z.object({ receiptId: idSchema }),
);

/**
 * The receipt counts from now on (R-BEL-03). the allocation reads `paymentMethod`, `paidOn`
 * and `sourceTransactionId` to create and allocate the payment (R-BEL-06, RCP-09).
 */
export const ReceiptFinalized = defineEvent(
  'receipt.finalized',
  1,
  z.object({
    receiptId: idSchema,
    direction: receiptDirectionSchema,
    contactId: idSchema.nullable(),
    receiptDate: dateSchema,
    dueDate: dateSchema.nullable(),
    grossCents: centsSchema,
    paymentMethod: receiptPaymentMethodSchema,
    paidOn: dateSchema.nullable(),
    sourceTransactionId: idSchema.nullable(),
    reverseCharge: receiptReverseChargeSchema,
    fileId: idSchema.nullable(),
  }),
);

/** A payment or its release changed the open amount. */
export const ReceiptOpenAmountChanged = defineEvent(
  'receipt.open_amount_changed',
  1,
  z.object({ receiptId: idSchema, openCents: centsSchema, status: receiptStatusSchema }),
);

/** The open amount reached 0. */
export const ReceiptPaid = defineEvent(
  'receipt.paid',
  1,
  z.object({ receiptId: idSchema, direction: receiptDirectionSchema, grossCents: centsSchema }),
);

/** The receipt no longer counts; `replacementId` is the draft entered again, if any. */
export const ReceiptCancelled = defineEvent(
  'receipt.cancelled',
  1,
  z.object({ receiptId: idSchema, replacementId: idSchema.nullable() }),
);
