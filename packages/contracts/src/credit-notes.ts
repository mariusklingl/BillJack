import { z } from 'zod';
import {
  centsSchema,
  dateSchema,
  idSchema,
  instantSchema,
  pageOf,
  pageQuerySchema,
} from './common.ts';
import { companyRequirementSchema } from './settings/company.ts';
import { correctionKindSchema, discountSchema, quantityMilliSchema } from './documents.ts';
import { invoiceStatusSchema } from './invoices.ts';

// Corrections of invoices (COR-01 … COR-05; rules R-KOR-01 … R-KOR-07; screens SCR-25, SCR-29).
// Routes under `/api/v1/corrections`; reading needs `read`, everything else `write`.
//
// A correction is an invoice row of `kind = 'correction'` that names the finalized invoice it
// corrects. It is never called "Gutschrift" – that is a different thing in VAT law; the interface
// says "Rechnungskorrektur" and, over the whole amount, "Stornorechnung".
//
// Amounts of a correction are negative: every item is the credited part of an invoice item with
// the opposite sign (quantity negative, unit price as credited). An item's `position` is the
// position of the invoice item it corrects, so the sheet names the lines of the invoice (R-KOR-01).
//
// Effect (R-KOR-05): a correction first lowers the open amount of the invoice. What it credits
// beyond that was paid already and is owed back: the correction keeps it as a negative open amount
// ("Erstattung fällig") until a refund is allocated to it. A correction status
// reads: `open` – refund due, nothing refunded; `partially_paid` – partly refunded; `paid` –
// settled (nothing owed back). An invoice whose whole amount is corrected is `cancelled`.

export const CORRECTION_REASON_MAX_LENGTH = 500;

// ───────────────────────────── what is credited ─────────────────────────────

/**
 * One invoice item a partial correction credits (R-KOR-04): how much of its quantity and at which
 * unit price. Both only go down – never above the invoice item; an item left out is not credited.
 */
export const correctionItemSelectionSchema = z.object({
  /** Position of the invoice item (1, 2, 3 …). */
  position: z.number().int().min(1).max(1000),
  /** Credited quantity in thousandths: more than 0, at most the quantity of the invoice item. */
  quantityMilli: quantityMilliSchema.min(1),
  /** Credited unit price: more than 0, at most the unit price of the invoice item. */
  unitPriceCents: centsSchema.min(1).max(99_999_999_99),
});
export type CorrectionItemSelection = z.infer<typeof correctionItemSelectionSchema>;

/**
 * Everything a person edits in a partial correction draft. Recipient, place of supply, service
 * date and reference are copied from the invoice and cannot be changed (R-KOR-01). Amounts are
 * never sent: the server calculates them (R-GELD-03).
 */
export const correctionDraftContentSchema = z.object({
  /** Why the invoice is corrected (COR-02) – required for finalizing. */
  reason: z.string().trim().max(CORRECTION_REASON_MAX_LENGTH).nullable(),
  invoiceDate: dateSchema.nullable(),
  subject: z.string().trim().max(200).nullable(),
  /** Plain text with `{{placeholders}}` (also `correction.invoice_number`, `…invoice_date`). */
  headerText: z.string().max(5000).nullable(),
  footerText: z.string().max(5000).nullable(),
  /** In the order of the invoice; each position at most once. */
  items: z.array(correctionItemSelectionSchema).max(200),
});
export type CorrectionDraftContent = z.infer<typeof correctionDraftContentSchema>;

/** `POST /corrections` – a partial correction draft; every correctable item fully selected. */
export const createCorrectionDraftRequestSchema = z.object({ invoiceId: idSchema });
export type CreateCorrectionDraftRequest = z.infer<typeof createCorrectionDraftRequestSchema>;

/** `PUT /corrections/:id` – the whole content; 409 `INVOICE_DRAFT_STALE` if `revision` is old. */
export const updateCorrectionDraftRequestSchema = z.object({
  revision: z.number().int().min(1),
  content: correctionDraftContentSchema,
});
export type UpdateCorrectionDraftRequest = z.infer<typeof updateCorrectionDraftRequestSchema>;

/**
 * `POST /corrections/cancel` (COR-01, R-KOR-03) – Storno in one step: creates the cancellation
 * over the whole invoice, finalizes it (own number, PDF) and sets the effect on the invoice, all
 * in one transaction. Send an `Idempotency-Key`.
 */
export const cancelInvoiceRequestSchema = z.object({
  invoiceId: idSchema,
  reason: z.string().trim().min(1).max(CORRECTION_REASON_MAX_LENGTH),
  /** Date of the cancellation; default today. Not before the invoice date. */
  invoiceDate: dateSchema.optional(),
  /**
   * Only for an invoice taken over without a contact: the contact the cancellation is addressed
   * to (R-KOR-01). An invoice with a contact keeps its own – the field is ignored then.
   */
  contactId: idSchema.optional(),
});
export type CancelInvoiceRequest = z.infer<typeof cancelInvoiceRequestSchema>;

/** `POST /corrections/:id/finalize` – the revision the person saw in the check. */
export const finalizeCorrectionRequestSchema = z.object({
  revision: z.number().int().min(1),
});
export type FinalizeCorrectionRequest = z.infer<typeof finalizeCorrectionRequestSchema>;

// ───────────────────────────── what can be corrected ─────────────────────────────

/** An invoice item with what finalized corrections already credited of it. */
export const correctionSourceItemSchema = z.object({
  position: z.number().int().min(1),
  name: z.string(),
  description: z.string().nullable(),
  quantityMilli: quantityMilliSchema,
  unit: z.string().nullable(),
  unitPriceCents: centsSchema,
  discount: discountSchema.nullable(),
  /** Quantity × unit price, before the discount. */
  amountCents: centsSchema,
  /** After the item's discount. */
  netCents: centsSchema,
  /** The part of `amountCents` finalized corrections already credited (≥ 0). */
  creditedAmountCents: centsSchema,
  /** The part of the item's discount (`amountCents − netCents`) they credited back (≥ 0). */
  creditedDiscountCents: centsSchema,
  /** A deduction line (amount ≤ 0) cannot be credited on its own. */
  correctable: z.boolean(),
});
export type CorrectionSourceItem = z.infer<typeof correctionSourceItemSchema>;

/** Why an invoice cannot be cancelled (or corrected at all) right now. */
export const CORRECTION_BLOCKERS = [
  /** R-KOR-07: the whole amount is corrected already – the invoice is cancelled. */
  'invoice_cancelled',
  /** A cancellation reverses the whole invoice; after a partial correction only the rest can go. */
  'invoice_corrected',
] as const;
export const correctionBlockerSchema = z.enum(CORRECTION_BLOCKERS);
export type CorrectionBlocker = z.infer<typeof correctionBlockerSchema>;

/**
 * `GET /corrections/source?invoiceId=` – what the storno dialog and the partial editor start
 * from. With it, `@billjack/domain` (`partialCorrectionOf`, `correctionEffect`) shows the effect
 * live; the server calculates again when finalizing. Reads only.
 */
export const correctionSourceSchema = z.object({
  invoiceId: idSchema,
  number: z.string(),
  invoiceDate: dateSchema,
  status: invoiceStatusSchema,
  recipientName: z.string(),
  grossCents: centsSchema,
  openCents: centsSchema,
  /** Sum of the items after their own discounts, before the total discount. */
  subtotalCents: centsSchema,
  totalDiscount: discountSchema.nullable(),
  totalDiscountCents: centsSchema,
  items: z.array(correctionSourceItemSchema),
  /** What finalized corrections credited so far (≥ 0): of the subtotal, the total discount, the total. */
  creditedSubtotalCents: centsSchema,
  creditedTotalDiscountCents: centsSchema,
  creditedCents: centsSchema,
  /** `grossCents − creditedCents`: what corrections may still credit (R-KOR-04). */
  correctableCents: centsSchema,
  /** `null`: a cancellation is possible. */
  cancelBlocker: correctionBlockerSchema.nullable(),
  /** The number the next finalized correction gets, as of now (nothing is reserved). */
  numberPreview: z.string(),
});
export type CorrectionSource = z.infer<typeof correctionSourceSchema>;

export const correctionSourceQuerySchema = z.object({ invoiceId: idSchema });

// ───────────────────────────── check before finalizing ─────────────────────────────

/** What the check of a correction draft can find. The interface maps a code to its sentence. */
export const CORRECTION_CHECK_CODES = [
  /** `detail.missing` lists what the company profile lacks (R-KOR-01 → R-RE-02). */
  'company_incomplete',
  /**
   * R-KOR-01 → R-RE-02: the recipient has no address. A taken-over invoice has none of its own;
   * its cancellation takes the address of the contact – add it there (or link a contact).
   */
  'recipient_address_missing',
  /** COR-02: the reason is required. */
  'reason_missing',
  'invoice_date_missing',
  /** The correction cannot be dated before the invoice it corrects. */
  'invoice_date_before_invoice',
  /** Nothing is selected, or what is selected credits 0,00 €. */
  'items_missing',
  /** `path` names the selection (`items.1.position`): no such item on the invoice. */
  'item_unknown',
  /** The same position is selected twice. */
  'item_duplicate',
  /** A deduction line (amount ≤ 0) cannot be credited. */
  'item_not_correctable',
  /** More quantity than the invoice item has (`items.0.quantityMilli`). */
  'item_quantity_exceeded',
  /** A higher unit price than the invoice item has (`items.0.unitPriceCents`). */
  'item_price_exceeded',
  /** With earlier corrections, more of the item than it is worth would be credited. */
  'item_already_credited',
  /** R-KOR-04: with earlier corrections, more than the invoice total would be credited. */
  'total_exceeded',
  /** R-KU-08: a text looks like a tax statement; `path`, `detail.excerpt`. */
  'tax_statement_in_text',
  /** A `{{placeholder}}` BillJack does not know would be printed as written; `detail.excerpt`. */
  'unknown_placeholder',
] as const;
export const correctionCheckCodeSchema = z.enum(CORRECTION_CHECK_CODES);
export type CorrectionCheckCode = z.infer<typeof correctionCheckCodeSchema>;

export const correctionCheckFindingSchema = z.object({
  code: correctionCheckCodeSchema,
  /** Every finding of a correction blocks finalizing. */
  severity: z.literal('blocker'),
  /** Field of the draft content (`reason`, `items.1.quantityMilli`). */
  path: z.string().nullable(),
  detail: z
    .object({
      missing: z.array(companyRequirementSchema).optional(),
      excerpt: z.string().optional(),
    })
    .optional(),
});
export type CorrectionCheckFinding = z.infer<typeof correctionCheckFindingSchema>;

/** What finalizing would do to the invoice and the correction (R-KOR-05). */
export const correctionEffectSchema = z.object({
  /** What the correction credits (> 0; its total is the negative of it). */
  creditedCents: centsSchema,
  invoiceOpenBeforeCents: centsSchema,
  invoiceOpenAfterCents: centsSchema,
  invoiceStatusAfter: invoiceStatusSchema,
  /** Owed back to the customer (≥ 0) – the correction's open amount is the negative of it. */
  refundDueCents: centsSchema,
});
export type CorrectionEffect = z.infer<typeof correctionEffectSchema>;

/** `GET /corrections/:id/check` – a draft only. Reads, never writes. */
export const correctionCheckResponseSchema = z.object({
  ready: z.boolean(),
  findings: z.array(correctionCheckFindingSchema),
  numberPreview: z.string(),
  /** `null` while the selection cannot be calculated (unknown or exceeded items). */
  effect: correctionEffectSchema.nullable(),
});
export type CorrectionCheck = z.infer<typeof correctionCheckResponseSchema>;

// ───────────────────────────── list ─────────────────────────────

/** `refund_due`: something is owed back (`open`, `partially_paid`); `settled`: nothing (`paid`). */
export const CORRECTION_LIST_TABS = ['all', 'draft', 'refund_due', 'settled'] as const;
export const correctionListTabSchema = z.enum(CORRECTION_LIST_TABS);
export type CorrectionListTab = z.infer<typeof correctionListTabSchema>;

/** `GET /corrections` – newest first; drafts first. */
export const correctionListQuerySchema = pageQuerySchema.extend({
  tab: correctionListTabSchema.default('all'),
  /** Every word must occur in number, recipient or subject. */
  q: z.string().trim().max(200).optional(),
  /** Only the corrections of this invoice (the invoice detail lists them, R-KOR-07). */
  invoiceId: idSchema.optional(),
  /** Date of the correction from … to, both inclusive. */
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
export type CorrectionListQuery = z.infer<typeof correctionListQuerySchema>;

export const correctionListItemSchema = z.object({
  id: idSchema,
  correctionKind: correctionKindSchema,
  status: invoiceStatusSchema,
  /** `null` while a draft. */
  number: z.string().nullable(),
  invoiceId: idSchema,
  invoiceNumber: z.string(),
  contactId: idSchema.nullable(),
  recipientName: z.string().nullable(),
  subject: z.string().nullable(),
  invoiceDate: dateSchema.nullable(),
  /** Negative (or 0 in an empty draft). */
  grossCents: centsSchema,
  /** Owed back (≥ 0); 0 in a draft. */
  refundDueCents: centsSchema,
  finalizedAt: instantSchema.nullable(),
  updatedAt: instantSchema,
});
export type CorrectionListItem = z.infer<typeof correctionListItemSchema>;

export const correctionListResponseSchema = pageOf(correctionListItemSchema);

/** `GET /corrections/:id/pdf` – `download=1` delivers an attachment instead of an inline file. */
export const correctionPdfQuerySchema = z.object({ download: z.enum(['0', '1']).optional() });

// ───────────────────────────── errors ─────────────────────────────

export const CORRECTION_ERROR_CODES = [
  /** 409 – a correction cannot be corrected; correct the invoice instead. */
  'CORRECTION_OF_CORRECTION',
  /** 409 – R-KOR-07: the invoice is cancelled already. */
  'INVOICE_ALREADY_CANCELLED',
  /** 409 – a cancellation after a partial correction; correct the rest instead. */
  'INVOICE_ALREADY_CORRECTED',
  /** 409 – R-KOR-04: more than the invoice total would be credited; `details` below. */
  'CORRECTION_TOTAL_EXCEEDED',
  /** 422 – the check has findings; `details.findings` lists them. */
  'CORRECTION_INCOMPLETE',
  /** 409 – a refund larger than what is owed back, or taking back more than was refunded. */
  'CORRECTION_REFUND_EXCEEDED',
  /**
   * 409 – a taken-over invoice knows only its total, not its items: it can only be cancelled as
   * a whole (then written anew), not corrected in part.
   */
  'CORRECTION_LEGACY_CANCEL_ONLY',
] as const;
export type CorrectionErrorCode = (typeof CORRECTION_ERROR_CODES)[number];

/** `details` of `CORRECTION_TOTAL_EXCEEDED`. */
export const correctionTotalExceededDetailsSchema = z.object({
  /** What corrections may still credit of the invoice. */
  correctableCents: centsSchema,
  /** What this correction would credit. */
  creditedCents: centsSchema,
});
export type CorrectionTotalExceededDetails = z.infer<typeof correctionTotalExceededDetailsSchema>;

/** `details` of `CORRECTION_INCOMPLETE`. */
export const correctionIncompleteDetailsSchema = z.object({
  findings: z.array(correctionCheckFindingSchema),
});
