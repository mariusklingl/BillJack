import { z } from 'zod';
import { CATEGORY_DETAIL_KEYS } from './categories.ts';
import {
  centsSchema,
  currencySchema,
  dateSchema,
  idSchema,
  instantSchema,
  nullableTextSchema,
  pageOf,
  pageQuerySchema,
} from './common.ts';
import { eInvoiceReadFindingSchema, eInvoiceSyntaxSchema } from './inbox.ts';
import { fileRefSchema } from './kernel/files.ts';

// Receipts (RCP-01 … RCP-11, RCP-18, RCP-19): incoming invoices, till receipts and other income.
// A draft can be changed and discarded; finalizing makes it immutable (R-BEL-03) – a mistake is
// corrected by cancelling the receipt and entering it again, the file stays linked.
// No VAT is deducted in the small-business regime: the gross amount is the expense (R-BEL-04).

export const RECEIPT_DIRECTIONS = ['expense', 'income'] as const;
export const receiptDirectionSchema = z.enum(RECEIPT_DIRECTIONS);
export type ReceiptDirection = z.infer<typeof receiptDirectionSchema>;

export const RECEIPT_STATUSES = ['draft', 'open', 'partially_paid', 'paid', 'cancelled'] as const;
export const receiptStatusSchema = z.enum(RECEIPT_STATUSES);
export type ReceiptStatus = z.infer<typeof receiptStatusSchema>;

/**
 * How the draft came into being (RCP-01, RCP-09, RCP-20): `email` – an attachment from the
 * mailbox inbox (RCP-15); `e_invoice` – an e-invoice (XRechnung/ZUGFeRD) whose data filled the
 * draft (RCP-13).
 */
export const RECEIPT_SOURCES = [
  'upload',
  'manual',
  'transaction',
  'self_made',
  'email',
  'e_invoice',
] as const;
export const receiptSourceSchema = z.enum(RECEIPT_SOURCES);
export type ReceiptSource = z.infer<typeof receiptSourceSchema>;

/**
 * "How was it paid?" (RCP-08): `bank` – a bank line is allocated later; `cash` and `private` –
 * paid from the cash box or from private money on `paidOn` (R-BEL-06, R-BEL-07; the movement and
 * its allocation are created by the allocation from this choice).
 */
export const RECEIPT_PAYMENT_METHODS = ['bank', 'cash', 'private'] as const;
export const receiptPaymentMethodSchema = z.enum(RECEIPT_PAYMENT_METHODS);
export type ReceiptPaymentMethod = z.infer<typeof receiptPaymentMethodSchema>;

/** A service bought abroad without German VAT: the buyer owes the tax (§ 13b UStG, R-KU-09). */
export const RECEIPT_REVERSE_CHARGE = ['none', 'eu', 'third_country'] as const;
export const receiptReverseChargeSchema = z.enum(RECEIPT_REVERSE_CHARGE);
export type ReceiptReverseCharge = z.infer<typeof receiptReverseChargeSchema>;

/** The tax rate § 13b applies to the amount of the receipt, in basis points (19 %). */
export const REVERSE_CHARGE_TAX_RATE_BP = 1900;

/**
 * What the § 13b result had to assume (R-KU-09, R-BEL-05), shown with it instead of calculating
 * silently: `service_date_missing` – no service day, the invoice date stands in;
 * `invoice_date_missing` – no invoice date, the latest day the law allows stands in;
 * `exchange_rate_estimated` – a receipt in foreign currency without the base converted with the
 * monthly average rate of the BMF: the EUR amount entered stands in, the sum is provisional.
 */
export const REVERSE_CHARGE_ASSUMPTIONS = [
  'service_date_missing',
  'invoice_date_missing',
  'exchange_rate_estimated',
] as const;
export const reverseChargeAssumptionSchema = z.enum(REVERSE_CHARGE_ASSUMPTIONS);
export type ReverseChargeAssumption = z.infer<typeof reverseChargeAssumptionSchema>;

/**
 * Where the rate of a receipt in foreign currency comes from (R-BEL-05): `estimated` – from the
 * EUR amounts entered (set when finalizing); `payment` – from the EUR amount of the payment that
 * settled it (set by the allocation).
 */
export const RECEIPT_EXCHANGE_RATE_SOURCES = ['estimated', 'payment'] as const;
export const receiptExchangeRateSourceSchema = z.enum(RECEIPT_EXCHANGE_RATE_SOURCES);
export type ReceiptExchangeRateSource = z.infer<typeof receiptExchangeRateSourceSchema>;

/** PDF and pictures; e-invoices as XML follow with RCP-13. */
export const RECEIPT_FILE_MIME_TYPES = ['application/pdf', 'image/png', 'image/jpeg'] as const;
export type ReceiptFileMimeType = (typeof RECEIPT_FILE_MIME_TYPES)[number];

/** The original of an e-invoice (RCP-13): kept as the file of its receipt. */
export const RECEIPT_E_INVOICE_MIME_TYPE = 'application/xml';

/**
 * What `POST /receipts/upload` and `PUT /receipts/:id/file` accept, detected from the content:
 * PDF, pictures and the XML of an e-invoice (RCP-13). An XML file that is no readable e-invoice
 * is refused (`RECEIPT_E_INVOICE_UNREADABLE`).
 */
export const RECEIPT_UPLOAD_MIME_TYPES = [
  ...RECEIPT_FILE_MIME_TYPES,
  RECEIPT_E_INVOICE_MIME_TYPE,
] as const;

/** A calendar quarter, `2027-Q2`: the period the tax of R-KU-09 is declared in. */
export const quarterSchema = z.string().regex(/^\d{4}-Q[1-4]$/);

// ── items ──────────────────────────────────────────────────────────────────────────────────

/** The details a category asks for (R-EUR-10): occasion, participants, place … – plain texts. */
export const receiptItemDetailsSchema = z.partialRecord(
  z.enum(CATEGORY_DETAIL_KEYS),
  z.string().trim().min(1).max(500),
);
export type ReceiptItemDetails = z.infer<typeof receiptItemDetailsSchema>;

/** The tax printed on the receipt – information only, never deducted (R-BEL-04). */
export const statedTaxSchema = z.object({
  rateBp: z.number().int().min(0).max(10_000),
  cents: centsSchema.min(0),
});
export type StatedTax = z.infer<typeof statedTaxSchema>;

/** One line of a draft: the part of the receipt that belongs to one category (RCP-05). */
export const receiptDraftItemSchema = z.object({
  /** `null` while not chosen. */
  categoryId: idSchema.nullable(),
  /** Gross, positive; `null` while not entered. */
  amountCents: centsSchema.min(1).nullable(),
  description: nullableTextSchema(500),
  /** R-BEL-10: the private part in percent – not a business expense (R-EUR-09). */
  privateSharePct: z.number().int().min(0).max(100).default(0),
  details: receiptItemDetailsSchema.default({}),
  statedTax: statedTaxSchema.nullable().default(null),
});
export type ReceiptDraftItem = z.infer<typeof receiptDraftItemSchema>;

export const receiptItemSchema = z.object({
  id: idSchema,
  position: z.number().int().min(1),
  categoryId: idSchema.nullable(),
  /** The name of the category now – for display; the category decides the report line. */
  categoryName: z.string().nullable(),
  amountCents: centsSchema.nullable(),
  description: z.string().nullable(),
  privateSharePct: z.number().int().min(0).max(100),
  /** The private part of `amountCents`, rounded commercially; 0 in a draft without an amount. */
  privateCents: centsSchema,
  details: receiptItemDetailsSchema,
  statedTax: statedTaxSchema.nullable(),
});
export type ReceiptItem = z.infer<typeof receiptItemSchema>;

// ── the receipt ────────────────────────────────────────────────────────────────────────────

/** The amount in the currency of the receipt (RCP-07); booked is the EUR amount (R-BEL-05). */
export const receiptOriginalAmountSchema = z.object({
  /** Minor units of `currency`, positive. */
  amountCents: centsSchema.min(1),
  currency: currencySchema.refine((value) => value !== 'EUR', 'Expected a foreign currency'),
});
export type ReceiptOriginalAmount = z.infer<typeof receiptOriginalAmountSchema>;

/** A receipt written by oneself because there is no original (R-GOBD-09). */
export const selfMadeReceiptSchema = z.object({
  /** What was paid for. */
  occasion: z.string().trim().min(1).max(500),
  /** Why there is no receipt from the other side. */
  reason: z.string().trim().min(1).max(500),
});
export type SelfMadeReceipt = z.infer<typeof selfMadeReceiptSchema>;

/**
 * Everything of a draft that can be edited. Saved as a whole (`PUT /receipts/:id`). The total is
 * never sent: it is the sum of the items (R-BEL-01). The file is changed by its own routes.
 */
export const receiptDraftContentSchema = z.object({
  direction: receiptDirectionSchema,
  /** The number the other side printed on the receipt. */
  number: nullableTextSchema(100),
  receiptDate: dateSchema.nullable(),
  contactId: idSchema.nullable(),
  /** The other side as free text – set from the contact when one is chosen, editable. */
  counterpartyName: nullableTextSchema(200),
  /** One day or a period, never both (R-BEL-09). */
  serviceDate: dateSchema.nullable(),
  servicePeriodStart: dateSchema.nullable(),
  servicePeriodEnd: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  /** Regularly recurring (rent, subscriptions): the basis of the ten-day rule (R-EUR-06). */
  isRecurring: z.boolean(),
  original: receiptOriginalAmountSchema.nullable(),
  reverseCharge: receiptReverseChargeSchema,
  /**
   * R-BEL-05/R-KU-09: for § 13b in foreign currency, the base in EUR converted with the monthly
   * average rate of the BMF for the month of the service. Without it the § 13b result is
   * provisional (`exchange_rate_estimated`). Ignored without § 13b or without a foreign amount.
   */
  reverseChargeBaseCents: centsSchema.min(0).nullable().optional(),
  paymentMethod: receiptPaymentMethodSchema,
  /** The day it was paid – needed for `cash` and `private`, `null` for `bank`. */
  paidOn: dateSchema.nullable(),
  selfMade: selfMadeReceiptSchema.nullable(),
  tags: z.array(z.string().trim().min(1).max(40)).max(20),
  notes: nullableTextSchema(2000),
  items: z.array(receiptDraftItemSchema).max(50),
});
export type ReceiptDraftContent = z.infer<typeof receiptDraftContentSchema>;

/**
 * `POST /receipts` (JSON) – a draft without a file: empty (`manual`), prefilled from a bank line
 * (`transaction`, RCP-09) or as an own receipt (`self_made`, RCP-20).
 */
export const createReceiptDraftRequestSchema = z
  .object({
    source: z.enum(['manual', 'transaction', 'self_made']).default('manual'),
    direction: receiptDirectionSchema.default('expense'),
    transactionId: idSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.source === 'transaction') !== (value.transactionId !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['transactionId'],
        message: 'Expected for source "transaction" only',
      });
    }
  });
export type CreateReceiptDraftRequest = z.infer<typeof createReceiptDraftRequestSchema>;

export const updateReceiptDraftRequestSchema = z.object({
  /** The revision this change is based on; another one → `RECEIPT_DRAFT_STALE`. */
  revision: z.number().int().min(1),
  content: receiptDraftContentSchema,
});
export type UpdateReceiptDraftRequest = z.infer<typeof updateReceiptDraftRequestSchema>;

/** § 13b as calculated when finalizing (R-KU-09); `null` for `reverseCharge = 'none'`. */
export const receiptReverseChargeResultSchema = z.object({
  baseCents: centsSchema,
  taxCents: centsSchema,
  period: quarterSchema,
  /** What had to be assumed; empty when nothing was (optional for older readers). */
  assumptions: z.array(reverseChargeAssumptionSchema).optional(),
});

export const receiptSchema = z.object({
  id: idSchema,
  status: receiptStatusSchema,
  /** Derived: open amount left and the due date has passed. */
  isOverdue: z.boolean(),
  revision: z.number().int().min(1),
  source: receiptSourceSchema,
  direction: receiptDirectionSchema,
  number: z.string().nullable(),
  receiptDate: dateSchema.nullable(),
  contactId: idSchema.nullable(),
  counterpartyName: z.string().nullable(),
  serviceDate: dateSchema.nullable(),
  servicePeriodStart: dateSchema.nullable(),
  servicePeriodEnd: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  isRecurring: z.boolean(),
  items: z.array(receiptItemSchema),
  /** Sum of the items (R-BEL-01). */
  grossCents: centsSchema,
  /** What is not paid yet: 0 … `grossCents`; 0 in a draft. */
  openCents: centsSchema,
  currency: z.literal('EUR'),
  original: receiptOriginalAmountSchema.nullable(),
  /**
   * R-BEL-05: foreign units per 1 EUR (six decimals) and where the rate comes from; `null` without
   * a foreign amount or in a draft. Optional for older readers.
   */
  exchangeRate: z.string().nullable().optional(),
  exchangeRateSource: receiptExchangeRateSourceSchema.nullable().optional(),
  reverseCharge: receiptReverseChargeSchema,
  /** The base in EUR entered for § 13b in foreign currency (see the draft content). */
  reverseChargeBaseCents: centsSchema.nullable().optional(),
  reverseChargeResult: receiptReverseChargeResultSchema.nullable(),
  paymentMethod: receiptPaymentMethodSchema,
  paidOn: dateSchema.nullable(),
  selfMade: selfMadeReceiptSchema.nullable(),
  /** The bank line the draft was made from (RCP-09). */
  sourceTransactionId: idSchema.nullable(),
  /** The cancelled receipt this one was entered again for (R-BEL-03). */
  replacesReceiptId: idSchema.nullable(),
  tags: z.array(z.string()),
  notes: z.string().nullable(),
  /** The original, stored unchanged (R-BEL-02); `null`: none yet, or an own receipt. */
  file: fileRefSchema.nullable(),
  finalizedAt: instantSchema.nullable(),
  cancelledAt: instantSchema.nullable(),
  cancelReason: z.string().nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type Receipt = z.infer<typeof receiptSchema>;

/** Another receipt that looks like the same one (RCP-11) – a warning, never a refusal. */
export const receiptDuplicateSchema = z.object({
  receiptId: idSchema,
  reason: z.enum(['same_file', 'same_number']),
  status: receiptStatusSchema,
  number: z.string().nullable(),
  counterpartyName: z.string().nullable(),
  receiptDate: dateSchema.nullable(),
  grossCents: centsSchema,
});
export type ReceiptDuplicate = z.infer<typeof receiptDuplicateSchema>;

/**
 * `POST /receipts/upload` (multipart: `file`, optional `direction`) → a draft with the file, and
 * the receipts that already carry the same file (R-BEL-02). `PUT /receipts/:id/file` (multipart
 * `file`) answers with the same shape.
 */
export const receiptUploadResponseSchema = z.object({
  receipt: receiptSchema,
  duplicates: z.array(receiptDuplicateSchema),
  /**
   * The e-invoice the new draft was read from (RCP-13, R-KU-05): an XML file or the XML embedded
   * in a PDF. `null`: nothing was read – a plain file, and always for `PUT /receipts/:id/file`,
   * which only swaps the file. With the finding `unreadable` the draft stayed empty.
   */
  eInvoice: z
    .object({
      syntax: eInvoiceSyntaxSchema,
      /** The XML was embedded in the PDF (ZUGFeRD / Factur-X). */
      embedded: z.boolean(),
      findings: z.array(eInvoiceReadFindingSchema),
    })
    .nullable()
    .optional(),
});
export type ReceiptUploadResponse = z.infer<typeof receiptUploadResponseSchema>;

/** `direction` of the upload form. */
export const receiptUploadFieldsSchema = z.object({
  direction: receiptDirectionSchema.default('expense'),
});

// ── list ───────────────────────────────────────────────────────────────────────────────────

export const receiptListItemSchema = z.object({
  id: idSchema,
  status: receiptStatusSchema,
  isOverdue: z.boolean(),
  direction: receiptDirectionSchema,
  number: z.string().nullable(),
  contactId: idSchema.nullable(),
  counterpartyName: z.string().nullable(),
  receiptDate: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  grossCents: centsSchema,
  openCents: centsSchema,
  /** The category of the only item; `null` without items or with several. */
  categoryName: z.string().nullable(),
  itemCount: z.number().int().min(0),
  hasFile: z.boolean(),
  finalizedAt: instantSchema.nullable(),
  createdAt: instantSchema,
});
export type ReceiptListItem = z.infer<typeof receiptListItemSchema>;

export const RECEIPT_LIST_TABS = [
  'all',
  'draft',
  'open',
  'overdue',
  'partially_paid',
  'paid',
  'cancelled',
] as const;
export const receiptListTabSchema = z.enum(RECEIPT_LIST_TABS);
export type ReceiptListTab = z.infer<typeof receiptListTabSchema>;

export const RECEIPT_SORTS = [
  'date',
  '-date',
  'added',
  '-added',
  'due',
  '-due',
  'gross',
  '-gross',
] as const;

const receiptFilterShape = {
  direction: receiptDirectionSchema.optional(),
  /** Words searched in number, other side, notes, tags and item descriptions. */
  q: z.string().trim().max(100).optional(),
  contactId: idSchema.optional(),
  categoryId: idSchema.optional(),
  /** Receipt date, both inclusive. */
  from: dateSchema.optional(),
  to: dateSchema.optional(),
};

export const receiptListQuerySchema = pageQuerySchema.extend({
  ...receiptFilterShape,
  tab: receiptListTabSchema.default('all'),
  sort: z.enum(RECEIPT_SORTS).default('-added'),
});
export type ReceiptListQuery = z.infer<typeof receiptListQuerySchema>;
export const receiptListResponseSchema = pageOf(receiptListItemSchema);

/** `GET /receipts/summary` – the counters of the tabs and the open sums, for the same filter. */
export const receiptSummaryQuerySchema = z.object(receiptFilterShape);
export const receiptSummaryResponseSchema = z.object({
  counts: z.object({
    all: z.number().int(),
    draft: z.number().int(),
    open: z.number().int(),
    overdue: z.number().int(),
    partially_paid: z.number().int(),
    paid: z.number().int(),
    cancelled: z.number().int(),
  }),
  /** Open amounts of finalized, not cancelled receipts. */
  openExpenseCents: centsSchema,
  openIncomeCents: centsSchema,
});
export type ReceiptSummaryResponse = z.infer<typeof receiptSummaryResponseSchema>;

/** `GET /receipts/export` – finalized receipts of the filter as CSV (formula cells defused). */
export const receiptExportQuerySchema = z.object({
  ...receiptFilterShape,
  tab: receiptListTabSchema.default('all'),
});

/** `GET /receipts/:id/file` – `download=1` delivers an attachment instead of an inline file. */
export const receiptFileQuerySchema = z.object({ download: z.enum(['0', '1']).optional() });

// ── check and finalize ─────────────────────────────────────────────────────────────────────

export const RECEIPT_CHECK_CODES = [
  'receipt_date_missing',
  'counterparty_missing',
  'items_missing',
  'item_category_missing',
  'item_amount_missing',
  /** An expense needs expense (or neutral) categories, an income income ones. */
  'item_category_direction',
  'item_category_archived',
  /** A detail the category asks for is empty (R-EUR-10); `detail.key` names it. */
  'item_detail_missing',
  /** Day and period at once, or only one end of a period, or end before start. */
  'service_period_invalid',
  /** `cash` or `private` without the day of payment. */
  'paid_on_missing',
  /** `bank` with a day of payment – the bank line carries it. */
  'paid_on_unexpected',
  /** Neither a file nor the two texts of an own receipt (R-GOBD-09). */
  'file_missing',
  /**
   * Info: § 13b without a service date or period – the quarter is taken from the invoice date
   * and marked as an assumption (R-KU-09).
   */
  'reverse_charge_service_date_missing',
  /**
   * Info: § 13b in foreign currency without the base converted with the monthly average rate of
   * the BMF – the result is provisional (R-BEL-05, R-KU-09).
   */
  'reverse_charge_base_missing',
  'reverse_charge_income',
  /** Info: another receipt carries the same file (R-BEL-02). */
  'duplicate_file',
  /** Info: another receipt of the same other side carries the same number (RCP-11). */
  'duplicate_number',
  /** Info: the receipt date lies in the future. */
  'receipt_date_in_future',
  /**
   * Info: an item is above 800 € without VAT and is a fixed asset with depreciation (R-BEL-08).
   */
  'possible_asset',
  /** Info: an item is above 250 € and up to 800 € without VAT: a low-value asset (R-BEL-08). */
  'possible_low_value_asset',
] as const;
export const receiptCheckCodeSchema = z.enum(RECEIPT_CHECK_CODES);
export type ReceiptCheckCode = z.infer<typeof receiptCheckCodeSchema>;

export const RECEIPT_CHECK_SEVERITIES = ['blocker', 'info'] as const;

export const receiptCheckFindingSchema = z.object({
  code: receiptCheckCodeSchema,
  severity: z.enum(RECEIPT_CHECK_SEVERITIES),
  /** The field, e.g. `items.1.categoryId`; `null` for the receipt as a whole. */
  path: z.string().nullable(),
  detail: z
    .object({
      key: z.enum(CATEGORY_DETAIL_KEYS).optional(),
      receiptId: idSchema.optional(),
    })
    .optional(),
});
export type ReceiptCheckFinding = z.infer<typeof receiptCheckFindingSchema>;

/** `GET /receipts/:id/check` */
export const receiptCheckResponseSchema = z.object({
  /** No blocker. */
  ready: z.boolean(),
  findings: z.array(receiptCheckFindingSchema),
  duplicates: z.array(receiptDuplicateSchema),
});
export type ReceiptCheck = z.infer<typeof receiptCheckResponseSchema>;

/** `POST /receipts/:id/finalize` */
export const finalizeReceiptRequestSchema = z.object({ revision: z.number().int().min(1) });
export type FinalizeReceiptRequest = z.infer<typeof finalizeReceiptRequestSchema>;

/**
 * `POST /receipts/:id/cancel` – a finalized receipt nothing is paid on (R-BEL-03). With
 * `reenter`, the answer carries a new draft with the same content and file.
 */
export const cancelReceiptRequestSchema = z.object({
  reason: z.string().trim().min(1).max(500),
  reenter: z.boolean().default(false),
});
export type CancelReceiptRequest = z.infer<typeof cancelReceiptRequestSchema>;
export const cancelReceiptResponseSchema = z.object({
  receipt: receiptSchema,
  /** The new draft; `null` without `reenter`. */
  draft: receiptSchema.nullable(),
});

export const RECEIPT_ERROR_CODES = [
  /** The draft was changed elsewhere since `revision`. */
  'RECEIPT_DRAFT_STALE',
  /** Finalizing refused; `details.findings` lists the blockers. */
  'RECEIPT_INCOMPLETE',
  /** The action needs a finalized receipt. */
  'RECEIPT_NOT_FINALIZED',
  /** A payment would push the open amount below 0 or above the total. */
  'RECEIPT_OPEN_AMOUNT_EXCEEDED',
  /** Cancelling refused: something is paid on the receipt – release the allocation first. */
  'RECEIPT_HAS_PAYMENTS',
  'RECEIPT_ALREADY_CANCELLED',
  /** The bank line of `transactionId` is fully allocated or ignored. */
  'RECEIPT_TRANSACTION_NOT_OPEN',
  /** An uploaded XML file is no readable e-invoice (RCP-13); nothing was stored. No `details`. */
  'RECEIPT_E_INVOICE_UNREADABLE',
] as const;
export type ReceiptErrorCode = (typeof RECEIPT_ERROR_CODES)[number];
