// Tables of the offers module. Only `apps/api/src/modules/offers` reads and
// writes them. An offer is no booking record. 🔒 Once `finalized_at` is set, a trigger lets only
// `status` (open → accepted | rejected | superseded, rejected → superseded), `sent_at` (once),
// `decided_at` (once), `invoice_id` (set once while accepted; dropped when the draft is discarded)
// and `updated_at` change, and the items are locked completely (migration `offers_guards`).
// Drafts can be changed and deleted.
import { OFFER_STATUSES, PLACES_OF_SUPPLY, TAX_CODES, TAX_REGIMES } from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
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
import { invoices } from './invoices.ts';
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const cents = (name: string) => bigint(name, { mode: 'number' });

const DISCOUNT_TYPES = ['percent', 'amount'] as const;

export const offers = pgTable(
  'offers',
  {
    id: id(),
    workspaceId: workspaceId(),
    status: text('status', { enum: OFFER_STATUSES }).notNull().default('draft'),
    /** NULL until finalized; from the range `offer`. */
    number: text('number'),
    /** Counts up with every saved change of the draft (optimistic locking of the editor). */
    revision: integer('revision').notNull().default(1),
    /** 1 for a first offer; a new version counts on from the one it replaces. */
    version: integer('version').notNull().default(1),
    previousOfferId: uuid('previous_offer_id').references((): AnyPgColumn => offers.id),

    contactId: uuid('contact_id').references(() => contacts.id),
    /** `DocumentRecipient`: the editable copy in a draft, the snapshot once finalized. */
    recipient: jsonb('recipient'),
    /** `IssuerSnapshot`, written when finalizing. */
    issuer: jsonb('issuer'),
    placeOfSupply: text('place_of_supply', { enum: PLACES_OF_SUPPLY }).notNull().default('DE'),
    offerDate: date('offer_date', { mode: 'string' }),
    validUntil: date('valid_until', { mode: 'string' }),
    reference: text('reference'),
    subject: text('subject'),
    headerText: text('header_text'),
    footerText: text('footer_text'),
    headerTextResolved: text('header_text_resolved'),
    footerTextResolved: text('footer_text_resolved'),

    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    taxMode: text('tax_mode', { enum: TAX_REGIMES }),
    totalDiscountType: text('total_discount_type', { enum: DISCOUNT_TYPES }),
    /** Basis points for `percent`, cents for `amount`. */
    totalDiscountValue: cents('total_discount_value'),
    netCents: cents('net_cents').notNull().default(0),
    taxCents: cents('tax_cents').notNull().default(0),
    grossCents: cents('gross_cents').notNull().default(0),

    finalizedAt: instant('finalized_at'),
    pdfFileId: uuid('pdf_file_id').references(() => files.id),
    pdfSha256: text('pdf_sha256'),
    /** First sending by mail – a mark, not a status. */
    sentAt: instant('sent_at'),
    /** When the customer accepted or rejected. */
    decidedAt: instant('decided_at'),
    /** The invoice draft "In Rechnung umwandeln" created; dropped when that draft is discarded. */
    invoiceId: uuid('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),

    /** Lower-case text the list searches in: number, recipient, subject. */
    searchText: text('search_text').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('offers_workspace_number_unique').on(t.workspaceId, t.number),
    // One invoice per offer and one offer per invoice.
    uniqueIndex('offers_invoice_unique').on(t.invoiceId),
    // A version is replaced by at most one newer version.
    uniqueIndex('offers_previous_unique').on(t.previousOfferId),
    index('offers_workspace_status_date_idx').on(t.workspaceId, t.status, t.offerDate, t.id),
    index('offers_workspace_contact_idx').on(t.workspaceId, t.contactId),
    check(
      'offers_status_check',
      sql`${t.status} in ('draft', 'open', 'accepted', 'rejected', 'superseded')`,
    ),
    check(
      'offers_place_of_supply_check',
      sql`${t.placeOfSupply} in ('DE', 'EU_B2B', 'NON_EU_B2B')`,
    ),
    check(
      'offers_tax_mode_check',
      sql`${t.taxMode} is null or ${t.taxMode} in ('small_business', 'standard')`,
    ),
    check('offers_currency_check', sql`${t.currency} = 'EUR'`),
    check('offers_revision_check', sql`${t.revision} >= 1`),
    check('offers_version_check', sql`${t.version} >= 1`),
    check(
      'offers_version_previous_check',
      sql`(${t.previousOfferId} is null and ${t.version} = 1)
        or (${t.previousOfferId} is not null and ${t.version} > 1)`,
    ),
    check(
      'offers_total_discount_check',
      sql`(${t.totalDiscountType} is null and ${t.totalDiscountValue} is null)
        or (${t.totalDiscountType} is not null and ${t.totalDiscountValue} is not null
            and ((${t.totalDiscountType} = 'percent' and ${t.totalDiscountValue} between 1 and 10000)
                 or (${t.totalDiscountType} = 'amount' and ${t.totalDiscountValue} >= 1)))`,
    ),
    check(
      'offers_valid_until_check',
      // A draft may be saved with any dates (the check names the problem); finalized never.
      sql`${t.status} = 'draft' or ${t.validUntil} >= ${t.offerDate}`,
    ),
    // A draft has no number and nothing finalizing writes; a finalized offer has all of it.
    check('offers_draft_check', sql`(${t.status} = 'draft') = (${t.finalizedAt} is null)`),
    check(
      'offers_draft_empty_check',
      sql`${t.finalizedAt} is not null
        or (${t.number} is null and ${t.pdfFileId} is null and ${t.pdfSha256} is null
            and ${t.issuer} is null and ${t.sentAt} is null and ${t.decidedAt} is null
            and ${t.invoiceId} is null and ${t.headerTextResolved} is null
            and ${t.footerTextResolved} is null)`,
    ),
    check(
      'offers_finalized_complete_check',
      sql`${t.finalizedAt} is null
        or (${t.number} is not null and ${t.offerDate} is not null and ${t.validUntil} is not null
            and ${t.recipient} is not null and ${t.issuer} is not null and ${t.taxMode} is not null
            and ${t.pdfFileId} is not null and ${t.pdfSha256} is not null
            and ${t.pdfSha256} ~ '^[0-9a-f]{64}$'
            and ${t.headerTextResolved} is not null and ${t.footerTextResolved} is not null)`,
    ),
    // Accepted and rejected offers say when; drafts and open offers have not been decided.
    check(
      'offers_decided_check',
      sql`(${t.status} in ('accepted', 'rejected') and ${t.decidedAt} is not null)
        or (${t.status} in ('draft', 'open') and ${t.decidedAt} is null)
        or ${t.status} = 'superseded'`,
    ),
    // Only an accepted offer becomes an invoice.
    check('offers_invoice_check', sql`${t.invoiceId} is null or ${t.status} = 'accepted'`),
    check('offers_amounts_check', sql`${t.netCents} + ${t.taxCents} = ${t.grossCents}`),
    tenantPolicy(),
  ],
);

/** 🔒 with their offer: no insert, update or delete once it is finalized. */
export const offerItems = pgTable(
  'offer_items',
  {
    id: id(),
    workspaceId: workspaceId(),
    offerId: uuid('offer_id')
      .notNull()
      .references(() => offers.id),
    position: integer('position').notNull(),
    productId: uuid('product_id').references(() => products.id),
    name: text('name').notNull().default(''),
    description: text('description'),
    /** Three decimals; the API speaks thousandths (`quantityMilli`). */
    quantity: numeric('quantity', { precision: 12, scale: 3 }).notNull(),
    unit: text('unit'),
    unitPriceCents: cents('unit_price_cents').notNull(),
    discountType: text('discount_type', { enum: DISCOUNT_TYPES }),
    discountValue: cents('discount_value'),
    taxCode: text('tax_code', { enum: TAX_CODES }).notNull().default('KU19'),
    taxRateBp: integer('tax_rate_bp').notNull().default(0),
    netCents: cents('net_cents').notNull(),
    taxCents: cents('tax_cents').notNull().default(0),
    grossCents: cents('gross_cents').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('offer_items_offer_position_unique').on(t.offerId, t.position),
    index('offer_items_workspace_idx').on(t.workspaceId, t.offerId),
    check('offer_items_position_check', sql`${t.position} >= 1`),
    check(
      'offer_items_discount_check',
      sql`(${t.discountType} is null and ${t.discountValue} is null)
        or (${t.discountType} is not null and ${t.discountValue} is not null
            and ((${t.discountType} = 'percent' and ${t.discountValue} between 1 and 10000)
                 or (${t.discountType} = 'amount' and ${t.discountValue} >= 1)))`,
    ),
    check('offer_items_tax_code_check', sql`${t.taxCode} in ('KU19', 'S19', 'S7', 'Z0', 'RC')`),
    check('offer_items_tax_rate_check', sql`${t.taxRateBp} between 0 and 10000`),
    check(
      'offer_items_ku_check',
      sql`${t.taxCode} <> 'KU19' or (${t.taxRateBp} = 0 and ${t.taxCents} = 0 and ${t.netCents} = ${t.grossCents})`,
    ),
    check('offer_items_sum_check', sql`${t.netCents} + ${t.taxCents} = ${t.grossCents}`),
    tenantPolicy(),
  ],
);
