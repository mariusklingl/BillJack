import { z } from 'zod';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the offers module. Saving a draft raises none. No event carries
// names, numbers or texts; an offer never reaches turnover, EÜR or bank matching.

export const OfferDraftCreated = defineEvent(
  'offer.draft_created',
  1,
  z.object({
    offerId: idSchema,
    contactId: idSchema.nullable(),
    /** `revision`: a new version of `previousOfferId`. */
    source: z.enum(['blank', 'revision']),
    previousOfferId: idSchema.nullable(),
  }),
);

export const OfferDraftDiscarded = defineEvent(
  'offer.draft_discarded',
  1,
  z.object({ offerId: idSchema }),
);

/** Number assigned, PDF stored; `supersededOfferId`: the older version this one replaces. */
export const OfferFinalized = defineEvent(
  'offer.finalized',
  1,
  z.object({
    offerId: idSchema,
    contactId: idSchema.nullable(),
    offerDate: dateSchema,
    validUntil: dateSchema,
    grossCents: centsSchema,
    pdfFileId: idSchema,
    supersededOfferId: idSchema.nullable(),
  }),
);

export const OfferAccepted = defineEvent('offer.accepted', 1, z.object({ offerId: idSchema }));

export const OfferRejected = defineEvent('offer.rejected', 1, z.object({ offerId: idSchema }));

/** "In Rechnung umwandeln": the invoice draft that was created for the offer. */
export const OfferConverted = defineEvent(
  'offer.converted',
  1,
  z.object({ offerId: idSchema, invoiceId: idSchema }),
);
