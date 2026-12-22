import { z } from 'zod';
import {
  centsSchema,
  dateSchema,
  idSchema,
  instantSchema,
  pageOf,
  pageQuerySchema,
  textSchema,
} from './common.ts';
import {
  correctionKindSchema,
  discountSchema,
  documentIssuerSchema,
  documentKindSchema,
  documentLayoutSchema,
  documentRecipientSchema,
  placeOfSupplySchema,
  quantityMilliSchema,
  taxCodeSchema,
} from './documents.ts';
import { fileRefSchema } from './kernel/files.ts';
import { companyRequirementSchema, issuerSnapshotSchema } from './settings/company.ts';
import { TAX_REGIMES } from './settings/tax-status.ts';

// Invoices (INV-01 … INV-15, INV-24, INV-25; screens SCR-20 … SCR-23; rules R-RE, R-KU, R-NUM).
// Routes under `/api/v1/invoices`; reading needs `read`, everything else `write`.
//
// A draft is freely editable and counts nowhere (R-RE-01). Finalizing gives it its number, freezes
// sender and recipient, renders and stores the PDF – all or nothing (R-RE-03). From then on only
// `status`, `openCents` and `firstSentAt` ever change (R-RE-04); the database enforces it.

export const INVOICE_STATUSES = ['draft', 'open', 'partially_paid', 'paid', 'cancelled'] as const;
export const invoiceStatusSchema = z.enum(INVOICE_STATUSES);
export type InvoiceStatus = z.infer<typeof invoiceStatusSchema>;

/** Reserved for advance, partial and final invoices (INV-19); only `standard` exists yet. */
export const BILLING_KINDS = ['standard', 'advance', 'partial', 'final'] as const;

// ───────────────────────────── draft content ─────────────────────────────

/** A line item as the editor sends it. In a draft the name may still be empty. */
export const invoiceDraftItemSchema = z.object({
  /** The product the line was taken from; the line keeps its own copy of all texts (PRD-03). */
  productId: idSchema.nullable(),
  name: z.string().trim().max(200),
  /** Printed below the name; line breaks are kept. */
  description: z.string().max(4000).nullable(),
  quantityMilli: quantityMilliSchema,
  /** The label of a unit ("Stunden"), as text. */
  unit: z.string().trim().max(40).nullable(),
  /** Per unit, in cents. Negative for a deduction written as its own line. */
  unitPriceCents: centsSchema.min(-99_999_999_99).max(99_999_999_99),
  discount: discountSchema.nullable(),
});
export type InvoiceDraftItem = z.infer<typeof invoiceDraftItemSchema>;

/**
 * Everything a person edits in a draft. Nearly all of it may be missing while the draft is being
 * written – what a finalized invoice needs is checked by `GET /invoices/:id/check` (R-RE-02),
 * not here. Amounts are never sent: the server calculates them (R-GELD-02, R-GELD-03).
 */
export const invoiceDraftContentSchema = z.object({
  contactId: idSchema.nullable(),
  /**
   * The editable copy of the recipient (INV-03). Taken from the contact when it is picked
   * (`GET /invoices/contact-defaults`), then changed freely without touching the contact.
   */
  recipient: documentRecipientSchema.nullable(),
  placeOfSupply: placeOfSupplySchema,
  invoiceDate: dateSchema.nullable(),
  /** Either one day … */
  serviceDate: dateSchema.nullable(),
  /** … or a period (both dates). */
  servicePeriodStart: dateSchema.nullable(),
  servicePeriodEnd: dateSchema.nullable(),
  /** Due date = invoice date + this (R-RE-06). */
  paymentTermDays: z.number().int().min(0).max(365).nullable(),
  /** Order number of the customer. */
  reference: z.string().trim().max(100).nullable(),
  subject: z.string().trim().max(200).nullable(),
  /** Plain text with `{{placeholders}}` (`PLACEHOLDER_KEYS`); resolved when finalizing. */
  headerText: z.string().max(5000).nullable(),
  footerText: z.string().max(5000).nullable(),
  /** In the order of the document. */
  items: z.array(invoiceDraftItemSchema).max(200),
  totalDiscount: discountSchema.nullable(),
  /**
   * R-PAY-01: print a GiroCode (EPC QR code) when finalizing. Left out: a new draft takes the
   * setting of the workspace (`GET /settings/layout`), a saved draft keeps what it has.
   */
  paymentCode: z.boolean().optional(),
});
export type InvoiceDraftContent = z.infer<typeof invoiceDraftContentSchema>;

/**
 * `POST /invoices` – a new draft with the defaults of the workspace (today, payment term, default
 * header and footer text) and, with `contactId`, the recipient of that contact.
 */
export const createInvoiceDraftRequestSchema = z.object({
  contactId: idSchema.optional(),
});
export type CreateInvoiceDraftRequest = z.infer<typeof createInvoiceDraftRequestSchema>;

/**
 * `PUT /invoices/:id` – the whole content of a draft (automatic saving, INV-09). `revision` is
 * the one the client last read: if the draft changed in between, the answer is 409
 * `INVOICE_DRAFT_STALE` and nothing is written.
 */
export const updateInvoiceDraftRequestSchema = z.object({
  revision: z.number().int().min(1),
  content: invoiceDraftContentSchema,
});
export type UpdateInvoiceDraftRequest = z.infer<typeof updateInvoiceDraftRequestSchema>;

// ───────────────────────────── what the API returns ─────────────────────────────

export const invoiceItemSchema = z.object({
  id: idSchema,
  /** 1, 2, 3 … */
  position: z.number().int().min(1),
  productId: idSchema.nullable(),
  name: z.string(),
  description: z.string().nullable(),
  quantityMilli: quantityMilliSchema,
  unit: z.string().nullable(),
  unitPriceCents: centsSchema,
  discount: discountSchema.nullable(),
  discountCents: centsSchema,
  taxCode: taxCodeSchema,
  taxRateBp: z.number().int().min(0),
  netCents: centsSchema,
  taxCents: centsSchema,
  grossCents: centsSchema,
});
export type InvoiceItem = z.infer<typeof invoiceItemSchema>;

/** `GET /invoices/:id` and the answer of every action on an invoice. */
export const invoiceSchema = z.object({
  id: idSchema,
  kind: documentKindSchema,
  status: invoiceStatusSchema,
  /** Derived (R-RE-06): open amount left and the due date has passed. */
  isOverdue: z.boolean(),
  /** `null` until finalized (R-NUM-01). */
  number: z.string().nullable(),
  /** Counts up with every saved change of a draft; frozen with the invoice. */
  revision: z.number().int().min(1),

  contactId: idSchema.nullable(),
  recipient: documentRecipientSchema.nullable(),
  placeOfSupply: placeOfSupplySchema,
  /** `placeOfSupply = 'DE'`: counts towards the total turnover of R-KU-06. */
  taxableDomestic: z.boolean(),
  invoiceDate: dateSchema.nullable(),
  serviceDate: dateSchema.nullable(),
  servicePeriodStart: dateSchema.nullable(),
  servicePeriodEnd: dateSchema.nullable(),
  paymentTermDays: z.number().int().nullable(),
  /** Invoice date + payment term; `null` while one of them is missing. */
  dueDate: dateSchema.nullable(),
  reference: z.string().nullable(),
  subject: z.string().nullable(),
  /** As written, with `{{placeholders}}` – also after finalizing (a duplicate starts from it). */
  headerText: z.string().nullable(),
  footerText: z.string().nullable(),
  /** Placeholders resolved, as printed; `null` in a draft. */
  headerTextResolved: z.string().nullable(),
  footerTextResolved: z.string().nullable(),

  items: z.array(invoiceItemSchema),
  /** Sum of the items before the total discount. */
  subtotalCents: centsSchema,
  totalDiscount: discountSchema.nullable(),
  totalDiscountCents: centsSchema,
  netCents: centsSchema,
  taxCents: centsSchema,
  grossCents: centsSchema,
  /** R-RE-07. A draft has none: 0. */
  openCents: centsSchema,
  currency: z.literal('EUR'),

  /** The tax regime copied when finalizing (R-KU-03); `null` in a draft. */
  taxMode: z.enum(TAX_REGIMES).nullable(),
  /** The frozen sender; `null` in a draft. */
  issuer: issuerSnapshotSchema.nullable(),
  /** Only on a correction: the invoice it corrects. */
  correction: z
    .object({
      invoiceId: idSchema,
      invoiceNumber: z.string(),
      invoiceDate: dateSchema,
      kind: correctionKindSchema,
      reason: z.string().nullable(),
    })
    .nullable(),
  /** Set when a recurring template created the draft. */
  recurringTemplateId: idSchema.nullable(),
  recurringPeriodStart: dateSchema.nullable(),
  /**
   * R-PAY-01: the switch for the GiroCode. On a finalized invoice: it was asked for – the code is
   * printed only when it could be built (a valid IBAN of the sender, a total above 0). Always
   * `false` on a correction and on invoices finalized before the switch existed.
   */
  paymentCode: z.boolean(),

  finalizedAt: instantSchema.nullable(),
  /** The stored PDF (R-RE-05); `null` in a draft. */
  pdf: fileRefSchema.nullable(),
  /** R-RE-09: sending is a mark, not a status. */
  firstSentAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type Invoice = z.infer<typeof invoiceSchema>;

export const invoiceListItemSchema = z.object({
  id: idSchema,
  kind: documentKindSchema,
  status: invoiceStatusSchema,
  isOverdue: z.boolean(),
  number: z.string().nullable(),
  contactId: idSchema.nullable(),
  /** First line of the recipient; `null` while a draft has none. */
  recipientName: z.string().nullable(),
  subject: z.string().nullable(),
  invoiceDate: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  grossCents: centsSchema,
  openCents: centsSchema,
  finalizedAt: instantSchema.nullable(),
  firstSentAt: instantSchema.nullable(),
  updatedAt: instantSchema,
});
export type InvoiceListItem = z.infer<typeof invoiceListItemSchema>;

/** The tabs of the list (INV-02). `overdue` is derived, not a stored status. */
export const INVOICE_LIST_TABS = [
  'all',
  'draft',
  'open',
  'overdue',
  'partially_paid',
  'paid',
  'cancelled',
] as const;
export const invoiceListTabSchema = z.enum(INVOICE_LIST_TABS);
export type InvoiceListTab = z.infer<typeof invoiceListTabSchema>;

export const INVOICE_SORTS = [
  'date',
  '-date',
  'number',
  '-number',
  'due',
  '-due',
  'gross',
  '-gross',
] as const;

/** Filters shared by list, summary and export. */
const invoiceFilterShape = {
  kind: documentKindSchema.default('invoice'),
  /** Every word must occur in number, recipient or subject. */
  q: z.string().trim().max(200).optional(),
  contactId: idSchema.optional(),
  /** Invoice date from … to, both inclusive. */
  from: dateSchema.optional(),
  to: dateSchema.optional(),
};

/** `GET /invoices` – newest first; drafts (no date yet) by their last change. */
export const invoiceListQuerySchema = pageQuerySchema.extend({
  ...invoiceFilterShape,
  tab: invoiceListTabSchema.default('all'),
  sort: z.enum(INVOICE_SORTS).default('-date'),
});
export type InvoiceListQuery = z.infer<typeof invoiceListQuerySchema>;

export const invoiceListResponseSchema = pageOf(invoiceListItemSchema);

/** `GET /invoices/summary` – the numbers at the tabs and the sums above the list (INV-01). */
export const invoiceSummaryQuerySchema = z.object(invoiceFilterShape);
export const invoiceSummaryResponseSchema = z.object({
  counts: z.object({
    all: z.number().int().min(0),
    draft: z.number().int().min(0),
    open: z.number().int().min(0),
    overdue: z.number().int().min(0),
    partially_paid: z.number().int().min(0),
    paid: z.number().int().min(0),
    cancelled: z.number().int().min(0),
  }),
  /** Sum of the open amounts of finalized invoices in the filter. */
  openCents: centsSchema,
  /** The part of it that is overdue. */
  overdueCents: centsSchema,
});
export type InvoiceSummary = z.infer<typeof invoiceSummaryResponseSchema>;

/** `GET /invoices/:id/pdf` – `download=1` delivers an attachment instead of an inline file. */
export const invoicePdfQuerySchema = z.object({ download: z.enum(['0', '1']).optional() });
export type InvoicePdfQuery = z.infer<typeof invoicePdfQuerySchema>;

/**
 * `GET /invoices/export` – the list in the filter as CSV (`text/csv; charset=utf-8`, `;` as
 * separator, one row per invoice, no drafts). Cells that start with `=`, `+`, `-`, `@`, tab or
 * carriage return get a leading `'` (docs/security.md, CSV injection).
 */
export const invoiceExportQuerySchema = z.object({
  ...invoiceFilterShape,
  tab: invoiceListTabSchema.default('all'),
});

// ───────────────────────────── helpers for the editor ─────────────────────────────

/** `GET /invoices/contact-defaults?contactId=` – what picking a contact puts into a draft. */
export const invoiceContactDefaultsQuerySchema = z.object({ contactId: idSchema });
export const invoiceContactDefaultsSchema = z.object({
  recipient: documentRecipientSchema,
  /** Of the contact, else of the company (SET-07). */
  paymentTermDays: z.number().int().min(0),
  /** Suggested from country and kind of the contact (R-KU-10). */
  placeOfSupply: placeOfSupplySchema,
  /** The whole greeting for `{{contact.greeting}}`. */
  greeting: z.string(),
  /** Where the invoice would be sent; `null`: the contact has no billing e-mail. */
  email: z.string().nullable(),
  /**
   * R-MAHN-01 (§ 286 Abs. 3 BGB): the notice on default for customers who are no business, and
   * whether it applies to this contact. Picking a contact puts it into the footer or takes it out.
   */
  consumerNotice: z.object({ text: z.string(), applies: z.boolean() }).optional(),
});
export type InvoiceContactDefaults = z.infer<typeof invoiceContactDefaultsSchema>;

/**
 * `GET /invoices/editor-context` – what the editor needs besides the draft to show the live
 * preview (INV-08) with `buildDocumentSnapshot` of `packages/domain`: the sender as of today,
 * the letterhead and the next number.
 */
export const invoiceEditorContextSchema = z.object({
  /** Parts the company profile lacks are empty texts. */
  issuer: documentIssuerSchema,
  layout: documentLayoutSchema,
  /** The regime of today; `null`: no tax status recorded yet. */
  taxMode: z.enum(TAX_REGIMES).nullable(),
  /** What the company profile still lacks for an invoice (R-RE-02). */
  companyMissing: z.array(companyRequirementSchema),
  /** The number the next finalized invoice gets, as of now (R-NUM-01: nothing is reserved). */
  numberPreview: z.string(),
  defaultPaymentTermDays: z.number().int().min(0),
});
export type InvoiceEditorContext = z.infer<typeof invoiceEditorContextSchema>;

// ───────────────────────────── check and finalize ─────────────────────────────

/**
 * What the check before finalizing can find (R-RE-02, R-RE-08, R-KU-02, R-KU-07, R-KU-08,
 * R-KU-10). The interface maps a code to its German sentence.
 */
export const INVOICE_CHECK_CODES = [
  /** `detail.missing` lists what the company profile lacks. */
  'company_incomplete',
  /** Standard taxation is not built yet; only the small-business regime can finalize. */
  'tax_regime_not_supported',
  /** An invoice goes to a contact: the list, the bank matching and sending rely on it. */
  'contact_missing',
  'recipient_name_missing',
  'recipient_address_missing',
  /** Place of supply abroad: the country of the customer must be on the invoice. */
  'recipient_country_missing',
  /** `EU_B2B`: the VAT ID of the customer is required. */
  'recipient_vat_id_missing',
  /** The country of the recipient contradicts the place of supply (e.g. `DE` with `EU_B2B`). */
  'place_of_supply_mismatch',
  'invoice_date_missing',
  /** Neither a service date nor a period. */
  'service_date_missing',
  /** Only one end of the period, the end before the start, or both a date and a period. */
  'service_period_invalid',
  'payment_term_missing',
  'subject_missing',
  'items_missing',
  /** `path` names the item (`items.2.name`). */
  'item_name_missing',
  /** Quantity 0 or negative on an invoice. */
  'item_quantity_invalid',
  /** A discount larger than the amount it applies to. */
  'discount_too_large',
  /** The total of an invoice must not be negative. */
  'total_negative',
  /** R-KU-08: a text looks like a tax statement; `path` names the field, `detail.excerpt` the words. */
  'tax_statement_in_text',
  /** A `{{placeholder}}` BillJack does not know would be printed as written; `detail.excerpt`. */
  'unknown_placeholder',
  /** R-RE-08: the date lies before the last finalized invoice (`detail.lastInvoiceDate`). */
  'date_before_last_invoice',
  /** R-KU-07: with this invoice the turnover would pass the limit of the year. */
  'threshold_exceeded',
  /** R-KU-04: 80 % or 95 % of the limit reached (`detail.level`). */
  'threshold_near',
  /**
   * R-KU-04: the total turnover of the year before (`detail.year`, `detail.turnoverCents`) lay
   * above 25.000 € while the tax status still says small business – needs an acknowledgement.
   */
  'prior_year_over_limit',
  /** The contact has no billing e-mail – sending will ask for an address. */
  'billing_email_missing',
] as const;
export const invoiceCheckCodeSchema = z.enum(INVOICE_CHECK_CODES);
export type InvoiceCheckCode = z.infer<typeof invoiceCheckCodeSchema>;

/**
 * `blocker`: finalizing is refused. `confirm`: finalizing needs the matching acknowledgement.
 * `info`: shown, nothing to do.
 */
export const INVOICE_CHECK_SEVERITIES = ['blocker', 'confirm', 'info'] as const;

export const THRESHOLD_LEVELS = ['ok', 'near_80', 'near_95', 'exceeded'] as const;
export const thresholdLevelSchema = z.enum(THRESHOLD_LEVELS);
export type ThresholdLevel = z.infer<typeof thresholdLevelSchema>;

export const invoiceCheckFindingSchema = z.object({
  code: invoiceCheckCodeSchema,
  severity: z.enum(INVOICE_CHECK_SEVERITIES),
  /** Field of the draft content the finding belongs to (`footerText`, `items.2.name`). */
  path: z.string().nullable(),
  detail: z
    .object({
      missing: z.array(companyRequirementSchema).optional(),
      excerpt: z.string().optional(),
      lastInvoiceDate: dateSchema.optional(),
      lastInvoiceNumber: z.string().optional(),
      level: thresholdLevelSchema.optional(),
      /** `prior_year_over_limit`: the year before and its total turnover (R-KU-06). */
      year: z.number().int().optional(),
      turnoverCents: centsSchema.optional(),
    })
    .optional(),
});
export type InvoiceCheckFinding = z.infer<typeof invoiceCheckFindingSchema>;

/** `GET /invoices/:id/check` – a draft only. Reads, never writes. */
export const invoiceCheckResponseSchema = z.object({
  /** No `blocker` among the findings. */
  ready: z.boolean(),
  findings: z.array(invoiceCheckFindingSchema),
  /** The number finalizing would assign right now. */
  numberPreview: z.string(),
  /**
   * R-KU-07, small-business regime and taxable in Germany only (else `null`): turnover received
   * in the calendar year of the invoice date (R-KU-06, by payment) + all open receivables taxable
   * in Germany, whatever their invoice date + this invoice, against the limit (100.000 €; 25.000 €
   * in the founding year, R-KU-04). `totalCents` is the sum of the three parts.
   */
  threshold: z
    .object({
      year: z.number().int(),
      receivedCents: centsSchema,
      openCents: centsSchema,
      thisInvoiceCents: centsSchema,
      totalCents: centsSchema,
      limitCents: centsSchema,
      level: thresholdLevelSchema,
    })
    .nullable(),
  /** Where the invoice would be sent afterwards (R-RE-10). */
  billingEmail: z.string().nullable(),
});
export type InvoiceCheck = z.infer<typeof invoiceCheckResponseSchema>;

/**
 * `POST /invoices/:id/finalize` (R-RE-03). Send an `Idempotency-Key`: a repeated request returns
 * the finalized invoice instead of a second number. Findings of severity `confirm` need their
 * acknowledgement here; both are written to the audit log.
 */
export const finalizeInvoiceRequestSchema = z.object({
  /** The revision the person saw in the check. */
  revision: z.number().int().min(1),
  acknowledge: z
    .object({
      /** R-KU-07: "I know this invoice passes the limit." */
      thresholdExceeded: z.boolean().default(false),
      /** R-RE-08: why the date lies before the last invoice. */
      dateBeforeLastReason: textSchema(500).nullable().default(null),
      /** R-KU-04: "I know the turnover of the year before lay above 25.000 €." */
      priorYearOverLimit: z.boolean().optional(),
    })
    .default({ thresholdExceeded: false, dateBeforeLastReason: null }),
});
export type FinalizeInvoiceRequest = z.infer<typeof finalizeInvoiceRequestSchema>;

export const INVOICE_ERROR_CODES = [
  /** 409 – the draft changed since `revision` was read. */
  'INVOICE_DRAFT_STALE',
  /** 422 – the check has blockers; `details.findings` lists them. */
  'INVOICE_INCOMPLETE',
  /** 422 – a `confirm` finding lacks its acknowledgement; `details.findings`. */
  'INVOICE_ACKNOWLEDGEMENT_REQUIRED',
  /** 409 – the action needs a finalized invoice (payments, sending, corrections). */
  'INVOICE_NOT_FINALIZED',
  /** 502 – the PDF could not be created; nothing was finalized, no number was used (R-NUM-02). */
  'INVOICE_PDF_FAILED',
  /** 409 – a payment would make the open amount negative or larger than the total (R-RE-07). */
  'INVOICE_OPEN_AMOUNT_EXCEEDED',
  /**
   * 409 – the document is a correction: drafts of corrections are edited, checked, finalized and
   * discarded under `/corrections`, and a correction is never duplicated.
   */
  'INVOICE_IS_CORRECTION',
] as const;
export type InvoiceErrorCode = (typeof INVOICE_ERROR_CODES)[number];
