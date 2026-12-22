import { z } from 'zod';
import {
  centsSchema,
  dateSchema,
  idSchema,
  instantSchema,
  pageOf,
  pageQuerySchema,
} from './common.ts';
import { discountSchema, documentRecipientSchema, placeOfSupplySchema } from './documents.ts';
import { invoiceDraftItemSchema, invoiceItemSchema } from './invoices.ts';
import { fileRefSchema } from './kernel/files.ts';
import { companyRequirementSchema, issuerSnapshotSchema } from './settings/company.ts';
import { TAX_REGIMES } from './settings/tax-status.ts';

// Offers (INV-23; routes under `/api/v1/offers`).
//
// An offer is no booking record: it never counts towards turnover, the EÜR, the small-business
// limit or the bank matching. A draft is freely editable. Finalizing gives it its number of the
// range `offer`, freezes sender and recipient and stores the PDF; from then on its content never
// changes – a changed offer is a new version (a new draft that replaces the old one once it is
// finalized). "In Rechnung umwandeln" creates exactly one invoice draft through the invoices
// module and links both.

/**
 * `draft` – editable, no number. `open` – finalized, waiting for the customer (sent or not:
 * `sentAt`). `accepted` / `rejected` – the customer decided. `superseded` – a newer version was
 * finalized. "Expired" is derived (`isExpired`), never stored.
 */
export const OFFER_STATUSES = ['draft', 'open', 'accepted', 'rejected', 'superseded'] as const;
export const offerStatusSchema = z.enum(OFFER_STATUSES);
export type OfferStatus = z.infer<typeof offerStatusSchema>;

/** Days an offer is valid when nothing else is entered. */
export const DEFAULT_OFFER_VALIDITY_DAYS = 30;

// ───────────────────────────── draft content ─────────────────────────────

/**
 * Everything a person edits in a draft. What finalizing needs is checked by `GET /offers/:id/check`,
 * not here. Amounts are never sent: the server calculates them (R-GELD-02, R-GELD-03).
 */
export const offerDraftContentSchema = z.object({
  contactId: idSchema.nullable(),
  /** The editable copy of the recipient, taken from the contact when it is picked. */
  recipient: documentRecipientSchema.nullable(),
  placeOfSupply: placeOfSupplySchema,
  offerDate: dateSchema.nullable(),
  /** The last day the offer can be accepted. */
  validUntil: dateSchema.nullable(),
  /** Order or inquiry number of the customer. */
  reference: z.string().trim().max(100).nullable(),
  subject: z.string().trim().max(200).nullable(),
  /** Plain text with `{{placeholders}}`; resolved when finalizing. */
  headerText: z.string().max(5000).nullable(),
  footerText: z.string().max(5000).nullable(),
  items: z.array(invoiceDraftItemSchema).max(200),
  totalDiscount: discountSchema.nullable(),
});
export type OfferDraftContent = z.infer<typeof offerDraftContentSchema>;

/** `POST /offers` – a new draft (today, valid for `DEFAULT_OFFER_VALIDITY_DAYS`). */
export const createOfferDraftRequestSchema = z.object({ contactId: idSchema.optional() });
export type CreateOfferDraftRequest = z.infer<typeof createOfferDraftRequestSchema>;

/** `PUT /offers/:id` – the whole content; `revision` as last read, else 409 `OFFER_DRAFT_STALE`. */
export const updateOfferDraftRequestSchema = z.object({
  revision: z.number().int().min(1),
  content: offerDraftContentSchema,
});
export type UpdateOfferDraftRequest = z.infer<typeof updateOfferDraftRequestSchema>;

// ───────────────────────────── what the API returns ─────────────────────────────

export const offerItemSchema = invoiceItemSchema;
export type OfferItem = z.infer<typeof offerItemSchema>;

/** `GET /offers/:id` and the answer of every action on an offer. */
export const offerSchema = z.object({
  id: idSchema,
  status: offerStatusSchema,
  /** Derived: `open` and the last valid day has passed. */
  isExpired: z.boolean(),
  /** `null` until finalized. */
  number: z.string().nullable(),
  /** Counts up with every saved change of a draft. */
  revision: z.number().int().min(1),
  /** 1 for a first offer, 2 for its first new version … */
  version: z.number().int().min(1),
  /** The offer this one is a new version of. */
  previousOfferId: idSchema.nullable(),
  /** The finalized newer version, once there is one. */
  supersededById: idSchema.nullable(),

  contactId: idSchema.nullable(),
  recipient: documentRecipientSchema.nullable(),
  /** The sender frozen at finalizing (as on the PDF); `null` in a draft. */
  issuer: issuerSnapshotSchema.nullable(),
  placeOfSupply: placeOfSupplySchema,
  offerDate: dateSchema.nullable(),
  validUntil: dateSchema.nullable(),
  reference: z.string().nullable(),
  subject: z.string().nullable(),
  headerText: z.string().nullable(),
  footerText: z.string().nullable(),
  /** As printed; `null` in a draft. */
  headerTextResolved: z.string().nullable(),
  footerTextResolved: z.string().nullable(),

  items: z.array(offerItemSchema),
  subtotalCents: centsSchema,
  totalDiscount: discountSchema.nullable(),
  totalDiscountCents: centsSchema,
  netCents: centsSchema,
  taxCents: centsSchema,
  grossCents: centsSchema,
  currency: z.literal('EUR'),
  /** The tax regime on the offer date, copied when finalizing; `null` in a draft. */
  taxMode: z.enum(TAX_REGIMES).nullable(),

  finalizedAt: instantSchema.nullable(),
  /** The stored PDF; `null` in a draft. */
  pdf: fileRefSchema.nullable(),
  /** First sending by mail – a mark, not a status. */
  sentAt: instantSchema.nullable(),
  /** When it was accepted or rejected. */
  decidedAt: instantSchema.nullable(),
  /** The invoice draft "In Rechnung umwandeln" created; `null` until then or once it was discarded. */
  invoiceId: idSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type Offer = z.infer<typeof offerSchema>;

export const offerListItemSchema = z.object({
  id: idSchema,
  status: offerStatusSchema,
  isExpired: z.boolean(),
  number: z.string().nullable(),
  version: z.number().int().min(1),
  contactId: idSchema.nullable(),
  recipientName: z.string().nullable(),
  subject: z.string().nullable(),
  offerDate: dateSchema.nullable(),
  validUntil: dateSchema.nullable(),
  grossCents: centsSchema,
  sentAt: instantSchema.nullable(),
  invoiceId: idSchema.nullable(),
  updatedAt: instantSchema,
});
export type OfferListItem = z.infer<typeof offerListItemSchema>;

/** The tabs of the list. `expired` is derived: `open` with the last valid day passed. */
export const OFFER_LIST_TABS = [
  'all',
  'draft',
  'open',
  'expired',
  'accepted',
  'rejected',
  'superseded',
] as const;
export const offerListTabSchema = z.enum(OFFER_LIST_TABS);
export type OfferListTab = z.infer<typeof offerListTabSchema>;

/** `GET /offers` – newest first (drafts by their last change). */
export const offerListQuerySchema = pageQuerySchema.extend({
  tab: offerListTabSchema.default('all'),
  /** Every word must occur in number, recipient or subject. */
  q: z.string().trim().max(200).optional(),
  contactId: idSchema.optional(),
});
export type OfferListQuery = z.infer<typeof offerListQuerySchema>;
export const offerListResponseSchema = pageOf(offerListItemSchema);

/** `GET /offers/summary?q=&contactId=` – the numbers at the tabs for the same filter. */
export const offerSummaryQuerySchema = offerListQuerySchema.pick({ q: true, contactId: true });
/** `GET /offers/summary` – the numbers at the tabs. */
const countSchema = z.number().int().min(0);
export const offerSummarySchema = z.object({
  counts: z.object({
    all: countSchema,
    draft: countSchema,
    open: countSchema,
    expired: countSchema,
    accepted: countSchema,
    rejected: countSchema,
    superseded: countSchema,
  }),
});
export type OfferSummary = z.infer<typeof offerSummarySchema>;

/** `GET /offers/:id/pdf` – `download=1` delivers an attachment. */
export const offerPdfQuerySchema = z.object({ download: z.enum(['0', '1']).optional() });

// ───────────────────────────── check and actions ─────────────────────────────

/** What the check before finalizing can find. The interface maps a code to its sentence. */
export const OFFER_CHECK_CODES = [
  /** `detail.missing` lists what the company profile lacks. */
  'company_incomplete',
  /** Standard taxation is not built yet. */
  'tax_regime_not_supported',
  'contact_missing',
  'recipient_name_missing',
  'recipient_address_missing',
  /** Place of supply abroad: the country of the customer must be on the offer. */
  'recipient_country_missing',
  /** `EU_B2B`: the VAT ID of the customer is required. */
  'recipient_vat_id_missing',
  /** The country of the recipient contradicts the place of supply. */
  'place_of_supply_mismatch',
  'offer_date_missing',
  'valid_until_missing',
  /** The last valid day lies before the offer date. */
  'valid_until_before_offer_date',
  'subject_missing',
  'items_missing',
  /** `path` names the item (`items.2.name`). */
  'item_name_missing',
  /** Quantity 0 or negative. */
  'item_quantity_invalid',
  /** A discount larger than the amount it applies to. */
  'discount_too_large',
  'total_negative',
  /** R-KU-08: a text looks like a tax statement; `path` names the field, `detail.excerpt`. */
  'tax_statement_in_text',
  /** A `{{placeholder}}` BillJack does not know; `detail.excerpt`. */
  'unknown_placeholder',
] as const;
export const offerCheckCodeSchema = z.enum(OFFER_CHECK_CODES);
export type OfferCheckCode = z.infer<typeof offerCheckCodeSchema>;

export const offerCheckFindingSchema = z.object({
  code: offerCheckCodeSchema,
  /** Field of the draft content the finding belongs to. */
  path: z.string().nullable(),
  detail: z
    .object({
      missing: z.array(companyRequirementSchema).optional(),
      excerpt: z.string().optional(),
    })
    .optional(),
});
export type OfferCheckFinding = z.infer<typeof offerCheckFindingSchema>;

/** `GET /offers/:id/check` – a draft only; every finding blocks finalizing. Reads, never writes. */
export const offerCheckResponseSchema = z.object({
  ready: z.boolean(),
  findings: z.array(offerCheckFindingSchema),
  /** The number finalizing would assign right now. */
  numberPreview: z.string(),
});
export type OfferCheck = z.infer<typeof offerCheckResponseSchema>;

/** `details` of `OFFER_INCOMPLETE`. */
export const offerIncompleteErrorDetailsSchema = z.object({
  findings: z.array(offerCheckFindingSchema),
});
export type OfferIncompleteErrorDetails = z.infer<typeof offerIncompleteErrorDetailsSchema>;

/** `details` of `OFFER_STATUS_CONFLICT`: the status the offer has. */
export const offerStatusConflictErrorDetailsSchema = z.object({ status: offerStatusSchema });

/** `POST /offers/:id/finalize` – a repeated request returns the finalized offer. */
export const finalizeOfferRequestSchema = z.object({ revision: z.number().int().min(1) });
export type FinalizeOfferRequest = z.infer<typeof finalizeOfferRequestSchema>;

/**
 * `POST /offers/:id/convert` – "In Rechnung umwandeln" of an accepted offer. Creates an invoice
 * draft (recipient, place of supply, subject, texts, items and discounts of the offer; today as
 * invoice date) once; asked again, it answers with the same draft (`created: false`).
 */
export const convertOfferResponseSchema = z.object({
  offer: offerSchema,
  invoiceId: idSchema,
  created: z.boolean(),
});
export type ConvertOfferResponse = z.infer<typeof convertOfferResponseSchema>;

export const OFFER_ERROR_CODES = [
  /** 409 – the draft changed since `revision` was read. */
  'OFFER_DRAFT_STALE',
  /** 422 – the check found something; `details`: `OfferIncompleteErrorDetails`. */
  'OFFER_INCOMPLETE',
  /**
   * 409 – the action does not fit the status (accepting a draft, converting an open offer, a new
   * version of a superseded one …); `details.status` names the status.
   */
  'OFFER_STATUS_CONFLICT',
  /** 502 – the PDF could not be created; nothing was finalized, no number was used. */
  'OFFER_PDF_FAILED',
] as const;
export type OfferErrorCode = (typeof OFFER_ERROR_CODES)[number];
