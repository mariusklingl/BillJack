import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import { documentKindSchema } from '../documents.ts';
import { invoiceStatusSchema } from '../invoices.ts';
import { defineEvent } from './define.ts';

// Events of the invoices module. Saving a draft automatically (PUT) raises none: a draft is
// work in progress and counts nowhere (R-RE-01); creating, discarding and finalizing do.

export const InvoiceDraftCreated = defineEvent(
  'invoice.draft_created',
  1,
  z.object({
    invoiceId: idSchema,
    kind: documentKindSchema,
    contactId: idSchema.nullable(),
    /** `offer`: "In Rechnung umwandeln" of an accepted offer. */
    source: z.enum(['blank', 'duplicate', 'recurring', 'correction', 'offer']),
  }),
);

export const InvoiceDraftDiscarded = defineEvent(
  'invoice.draft_discarded',
  1,
  z.object({ invoiceId: idSchema, kind: documentKindSchema }),
);

/** The document exists from now on: number assigned, PDF stored (R-RE-03). */
export const InvoiceFinalized = defineEvent(
  'invoice.finalized',
  1,
  z.object({
    invoiceId: idSchema,
    kind: documentKindSchema,
    number: z.string(),
    contactId: idSchema.nullable(),
    invoiceDate: dateSchema,
    dueDate: dateSchema.nullable(),
    grossCents: centsSchema,
    taxableDomestic: z.boolean(),
    pdfFileId: idSchema,
  }),
);

/** A payment, a correction or a write-off changed the open amount (R-RE-07). */
export const InvoiceOpenAmountChanged = defineEvent(
  'invoice.open_amount_changed',
  1,
  z.object({
    invoiceId: idSchema,
    openCents: centsSchema,
    status: invoiceStatusSchema,
  }),
);

/** The open amount reached 0. */
export const InvoicePaid = defineEvent(
  'invoice.paid',
  1,
  z.object({ invoiceId: idSchema, number: z.string(), grossCents: centsSchema }),
);

/** A cancellation (Storno) was finalized for this invoice (R-KOR-03). */
export const InvoiceCancelled = defineEvent(
  'invoice.cancelled',
  1,
  z.object({ invoiceId: idSchema, number: z.string(), correctionId: idSchema }),
);
