// Tables of the invoices module (docs/data-model.md §4). Only `apps/api/src/modules/invoices`
// reads and writes them. 🔒 Once `finalized_at` is set, a trigger lets only `status`,
// `open_cents`, `first_sent_at` and `updated_at` change, and the items are locked completely
// (migration 0009_invoices_guards, R-RE-04, R-GOBD-01). Drafts can be changed and deleted.
import {
  BILLING_KINDS,
  CORRECTION_KINDS,
  DOCUMENT_KINDS,
  INVOICE_STATUSES,
  PLACES_OF_SUPPLY,
  TAX_CODES,
  TAX_REGIMES,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  char,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { products } from './catalog.ts';
import { contacts } from './contacts.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const cents = (name: string) => bigint(name, { mode: 'number' });

const DISCOUNT_TYPES = ['percent', 'amount'] as const;

export const invoices = pgTable(
  'invoices',
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: text('kind', { enum: DOCUMENT_KINDS }).notNull().default('invoice'),
    /** Reserved for advance, partial and final invoices (INV-19). */
    billingKind: text('billing_kind', { enum: BILLING_KINDS }).notNull().default('standard'),
    status: text('status', { enum: INVOICE_STATUSES }).notNull().default('draft'),
    /** NULL until finalized (R-NUM-01). */
    number: text('number'),
    /** Counts up with every saved change of the draft (optimistic locking of the editor). */
    revision: integer('revision').notNull().default(1),

    contactId: uuid('contact_id').references(() => contacts.id),
    /** `DocumentRecipient`: the editable copy in a draft, the snapshot once finalized. */
    recipient: jsonb('recipient'),
    /** `IssuerSnapshot`, written when finalizing (R-RE-03). */
    issuer: jsonb('issuer'),
    placeOfSupply: text('place_of_supply', { enum: PLACES_OF_SUPPLY }).notNull().default('DE'),
    /** Counts towards the total turnover of R-KU-06. */
    taxableDomestic: boolean('taxable_domestic').notNull().default(true),

    invoiceDate: date('invoice_date', { mode: 'string' }),
    serviceDate: date('service_date', { mode: 'string' }),
    servicePeriodStart: date('service_period_start', { mode: 'string' }),
    servicePeriodEnd: date('service_period_end', { mode: 'string' }),
    paymentTermDays: integer('payment_term_days'),
    /** Invoice date + payment term (R-RE-06), kept for filters and the overdue check. */
    dueDate: date('due_date', { mode: 'string' }),
    reference: text('reference'),
    subject: text('subject'),
    /** As written, with `{{placeholders}}` – kept that way so a duplicate starts from the source. */
    headerText: text('header_text'),
    footerText: text('footer_text'),
    /** Placeholders resolved, as printed; written when finalizing (R-RE-03). */
    headerTextResolved: text('header_text_resolved'),
    footerTextResolved: text('footer_text_resolved'),

    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    /** Reserved for net price entry under standard taxation (INV-21). */
    priceMode: text('price_mode', { enum: ['gross', 'net'] })
      .notNull()
      .default('gross'),
    /** The tax regime on the service date, copied when finalizing (R-KU-03). */
    taxMode: text('tax_mode', { enum: TAX_REGIMES }),
    totalDiscountType: text('total_discount_type', { enum: DISCOUNT_TYPES }),
    /** Basis points for `percent`, cents for `amount`. */
    totalDiscountValue: cents('total_discount_value'),
    netCents: cents('net_cents').notNull().default(0),
    taxCents: cents('tax_cents').notNull().default(0),
    grossCents: cents('gross_cents').notNull().default(0),
    /** Maintained value (R-RE-07); 0 in a draft. Negative only on a correction (R-KOR-05). */
    openCents: cents('open_cents').notNull().default(0),

    /** Correction → the invoice it corrects (R-KOR-01). */
    correctsInvoiceId: uuid('corrects_invoice_id').references((): AnyPgColumn => invoices.id),
    correctionKind: text('correction_kind', { enum: CORRECTION_KINDS }),
    correctionReason: text('correction_reason'),
    /** Set when a recurring template created the draft (FK added there). */
    recurringTemplateId: uuid('recurring_template_id'),
    recurringPeriodStart: date('recurring_period_start', { mode: 'string' }),
    /**
     * R-PAY-01: print a GiroCode when finalizing. A new invoice draft takes the setting of the
     * workspace; corrections and invoices finalized before the switch existed stay `false`.
     */
    paymentCode: boolean('payment_code').notNull().default(false),
    /** An old invoice taken over from another system. */
    legacy: boolean('legacy').notNull().default(false),

    finalizedAt: instant('finalized_at'),
    pdfFileId: uuid('pdf_file_id').references(() => files.id),
    pdfSha256: text('pdf_sha256'),
    /** R-RE-09: sending is a mark, not a status. */
    firstSentAt: instant('first_sent_at'),
    /** R-GOBD-04: 8 years from the end of the year the invoice was finalized in. */
    retentionClass: text('retention_class').notNull().default('invoice'),
    retainUntil: date('retain_until', { mode: 'string' }),

    /** Lower-case text the list searches in: number, recipient, subject. */
    searchText: text('search_text').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // Invoices and corrections have their own ranges (R-KOR-02).
    uniqueIndex('invoices_workspace_kind_number_unique').on(t.workspaceId, t.kind, t.number),
    index('invoices_workspace_status_date_idx').on(t.workspaceId, t.status, t.invoiceDate, t.id),
    index('invoices_workspace_contact_idx').on(t.workspaceId, t.contactId),
    index('invoices_workspace_due_idx').on(t.workspaceId, t.dueDate),
    index('invoices_corrects_idx').on(t.correctsInvoiceId),
    check('invoices_kind_check', sql`${t.kind} in ('invoice', 'correction')`),
    check(
      'invoices_billing_kind_check',
      sql`${t.billingKind} in ('standard', 'advance', 'partial', 'final')`,
    ),
    check(
      'invoices_status_check',
      sql`${t.status} in ('draft', 'open', 'partially_paid', 'paid', 'cancelled')`,
    ),
    check(
      'invoices_place_of_supply_check',
      sql`${t.placeOfSupply} in ('DE', 'EU_B2B', 'NON_EU_B2B')`,
    ),
    check('invoices_price_mode_check', sql`${t.priceMode} in ('gross', 'net')`),
    check(
      'invoices_tax_mode_check',
      sql`${t.taxMode} is null or ${t.taxMode} in ('small_business', 'standard')`,
    ),
    check('invoices_currency_check', sql`${t.currency} = 'EUR'`),
    check('invoices_revision_check', sql`${t.revision} >= 1`),
    // A CHECK passes when its expression is NULL, so every branch below that compares a nullable
    // column first says the column is there (migration 0014_null_safe_checks).
    check(
      'invoices_payment_term_check',
      sql`${t.paymentTermDays} is null or ${t.paymentTermDays} between 0 and 365`,
    ),
    check(
      'invoices_total_discount_check',
      sql`(${t.totalDiscountType} is null and ${t.totalDiscountValue} is null)
        or (${t.totalDiscountType} is not null and ${t.totalDiscountValue} is not null
            and ((${t.totalDiscountType} = 'percent' and ${t.totalDiscountValue} between 1 and 10000)
                 or (${t.totalDiscountType} = 'amount' and ${t.totalDiscountValue} >= 1)))`,
    ),
    // A draft has no number and no open amount; a finalized invoice has everything R-RE-03 writes.
    check('invoices_draft_check', sql`(${t.status} = 'draft') = (${t.finalizedAt} is null)`),
    check(
      'invoices_draft_empty_check',
      sql`${t.finalizedAt} is not null
        or (${t.number} is null and ${t.openCents} = 0 and ${t.pdfFileId} is null
            and ${t.issuer} is null and ${t.firstSentAt} is null
            and ${t.headerTextResolved} is null and ${t.footerTextResolved} is null)`,
    ),
    check(
      'invoices_finalized_complete_check',
      sql`${t.finalizedAt} is null
        or (${t.number} is not null and ${t.invoiceDate} is not null and ${t.recipient} is not null
            and ${t.issuer} is not null and ${t.taxMode} is not null
            and ${t.pdfFileId} is not null and ${t.pdfSha256} is not null
            and ${t.pdfSha256} ~ '^[0-9a-f]{64}$'
            and ${t.retainUntil} is not null
            and ${t.headerTextResolved} is not null and ${t.footerTextResolved} is not null
            and (${t.serviceDate} is not null
                 or (${t.servicePeriodStart} is not null and ${t.servicePeriodEnd} is not null)))`,
    ),
    check(
      'invoices_service_period_check',
      sql`${t.servicePeriodStart} is null or ${t.servicePeriodEnd} is null
        or ${t.servicePeriodStart} <= ${t.servicePeriodEnd}`,
    ),
    // R-RE-07: the open amount of an invoice stays between 0 and its total; "paid" means 0.
    check(
      'invoices_open_range_check',
      sql`${t.kind} <> 'invoice'
        or (${t.grossCents} >= 0 and ${t.openCents} between 0 and ${t.grossCents})`,
    ),
    check('invoices_paid_check', sql`${t.status} <> 'paid' or ${t.openCents} = 0`),
    // R-KOR-01: a correction names its invoice, an invoice never does.
    check(
      'invoices_correction_check',
      sql`(${t.kind} = 'invoice' and ${t.correctsInvoiceId} is null and ${t.correctionKind} is null)
        or (${t.kind} = 'correction' and ${t.correctsInvoiceId} is not null
            and ${t.correctionKind} is not null
            and ${t.correctionKind} in ('cancellation', 'partial'))`,
    ),
    tenantPolicy(),
  ],
);

/** 🔒 with their invoice: no insert, update or delete once it is finalized. */
export const invoiceItems = pgTable(
  'invoice_items',
  {
    id: id(),
    workspaceId: workspaceId(),
    invoiceId: uuid('invoice_id')
      .notNull()
      .references(() => invoices.id),
    /** 1, 2, 3 … in the order of the document. */
    position: integer('position').notNull(),
    /** Where the line came from; the line keeps its own copy of all texts (PRD-03). */
    productId: uuid('product_id').references(() => products.id),
    name: text('name').notNull().default(''),
    description: text('description'),
    /** Three decimals; the API speaks thousandths (`quantityMilli`). */
    quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
    unit: text('unit'),
    /** UN/ECE Rec. 20 – for e-invoices later (INV-20). */
    unitCode: text('unit_code'),
    unitPriceCents: cents('unit_price_cents').notNull(),
    discountType: text('discount_type', { enum: DISCOUNT_TYPES }),
    /** Basis points for `percent`, cents for `amount`. */
    discountValue: cents('discount_value'),
    /** Stored for every item, also in the small-business regime (R-KU-01). */
    taxCode: text('tax_code', { enum: TAX_CODES }).notNull().default('KU19'),
    taxRateBp: integer('tax_rate_bp').notNull().default(0),
    netCents: cents('net_cents').notNull(),
    taxCents: cents('tax_cents').notNull().default(0),
    grossCents: cents('gross_cents').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('invoice_items_invoice_position_unique').on(t.invoiceId, t.position),
    index('invoice_items_workspace_idx').on(t.workspaceId, t.invoiceId),
    check('invoice_items_position_check', sql`${t.position} >= 1`),
    check(
      'invoice_items_discount_check',
      sql`(${t.discountType} is null and ${t.discountValue} is null)
        or (${t.discountType} is not null and ${t.discountValue} is not null
            and ((${t.discountType} = 'percent' and ${t.discountValue} between 1 and 10000)
                 or (${t.discountType} = 'amount' and ${t.discountValue} >= 1)))`,
    ),
    check('invoice_items_tax_code_check', sql`${t.taxCode} in ('KU19', 'S19', 'S7', 'Z0', 'RC')`),
    check('invoice_items_tax_rate_check', sql`${t.taxRateBp} between 0 and 10000`),
    // R-KU-01: no tax in the small-business code.
    check(
      'invoice_items_ku_check',
      sql`${t.taxCode} <> 'KU19' or (${t.taxRateBp} = 0 and ${t.taxCents} = 0 and ${t.netCents} = ${t.grossCents})`,
    ),
    check('invoice_items_sum_check', sql`${t.netCents} + ${t.taxCents} = ${t.grossCents}`),
    tenantPolicy(),
  ],
);
