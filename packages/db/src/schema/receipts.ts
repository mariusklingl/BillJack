// Tables of the receipts module (docs/data-model.md §5). Only `apps/api/src/modules/receipts`
// reads and writes them. 🔒 Once `finalized_at` is set, a trigger lets only `status`,
// `open_cents`, `cancelled_at`, `cancel_reason` and `updated_at` change, and the items are locked
// completely (migration 0013_receipts_guards, R-BEL-03, R-GOBD-01). Drafts can be changed and
// deleted.
import {
  RECEIPT_DIRECTIONS,
  RECEIPT_EXCHANGE_RATE_SOURCES,
  RECEIPT_PAYMENT_METHODS,
  RECEIPT_REVERSE_CHARGE,
  RECEIPT_SOURCES,
  RECEIPT_STATUSES,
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
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { transactions } from './banking.ts';
import { categories } from './categories.ts';
import { contacts } from './contacts.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const cents = (name: string) => bigint(name, { mode: 'number' });

export const receipts = pgTable(
  'receipts',
  {
    id: id(),
    workspaceId: workspaceId(),
    status: text('status', { enum: RECEIPT_STATUSES }).notNull().default('draft'),
    /** Counts up with every saved change of the draft (optimistic locking of the editor). */
    revision: integer('revision').notNull().default(1),
    source: text('source', { enum: RECEIPT_SOURCES }).notNull().default('manual'),
    direction: text('direction', { enum: RECEIPT_DIRECTIONS }).notNull().default('expense'),

    /** The number the other side printed on the receipt. */
    number: text('number'),
    receiptDate: date('receipt_date', { mode: 'string' }),
    contactId: uuid('contact_id').references(() => contacts.id),
    /** The other side as text: the copy that stays when the contact changes. */
    counterpartyName: text('counterparty_name'),
    serviceDate: date('service_date', { mode: 'string' }),
    servicePeriodStart: date('service_period_start', { mode: 'string' }),
    servicePeriodEnd: date('service_period_end', { mode: 'string' }),
    dueDate: date('due_date', { mode: 'string' }),
    /** R-BEL-09: regularly recurring – the basis of the ten-day rule (R-EUR-06). */
    isRecurring: boolean('is_recurring').notNull().default(false),

    /** Sum of the items (R-BEL-01); the gross amount is the expense (R-BEL-04). */
    grossCents: cents('gross_cents').notNull().default(0),
    /** Maintained value: what is not paid yet; 0 in a draft. */
    openCents: cents('open_cents').notNull().default(0),
    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    /** RCP-07: the amount in the currency of the receipt, minor units. */
    originalAmountCents: cents('original_amount_cents'),
    originalCurrency: char('original_currency', { length: 3 }),
    /**
     * R-BEL-05: foreign units per 1 EUR and where the rate comes from – `estimated` (from the EUR
     * amounts entered, set when finalizing) or `payment` (from the EUR amount of the payment that
     * settled the receipt, set by the allocation).
     */
    exchangeRate: text('exchange_rate'),
    exchangeRateSource: text('exchange_rate_source', { enum: RECEIPT_EXCHANGE_RATE_SOURCES }),

    /** § 13b UStG (R-KU-09); base, tax and quarter are written when finalizing. */
    reverseCharge: text('reverse_charge', { enum: RECEIPT_REVERSE_CHARGE })
      .notNull()
      .default('none'),
    rcBaseCents: cents('rc_base_cents'),
    rcTaxCents: cents('rc_tax_cents'),
    /** `2027-Q2` */
    rcPeriod: text('rc_period'),
    /**
     * R-BEL-05/R-KU-09: the base in EUR the user entered for a receipt in foreign currency
     * (converted with the monthly average rate of the BMF); NULL = not entered.
     */
    rcBaseInputCents: cents('rc_base_input_cents'),
    /** What the § 13b result had to assume (`REVERSE_CHARGE_ASSUMPTIONS`); empty in a draft. */
    rcAssumptions: text('rc_assumptions')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),

    /** RCP-08: how it was paid; `paid_on` only for `cash` and `private` (R-BEL-06). */
    paymentMethod: text('payment_method', { enum: RECEIPT_PAYMENT_METHODS })
      .notNull()
      .default('bank'),
    paidOn: date('paid_on', { mode: 'string' }),
    /** R-GOBD-09: an own receipt – what was paid for and why there is no original. */
    selfMadeOccasion: text('self_made_occasion'),
    selfMadeReason: text('self_made_reason'),
    /** RCP-09: the bank line the draft was made from. */
    sourceTransactionId: uuid('source_transaction_id').references(() => transactions.id),
    /** R-BEL-03: the cancelled receipt this one was entered again for. */
    replacesReceiptId: uuid('replaces_receipt_id').references((): AnyPgColumn => receipts.id),

    tags: text('tags')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    notes: text('notes'),
    /** The original, stored unchanged (R-BEL-02); the hash finds the same file again. */
    fileId: uuid('file_id').references(() => files.id),
    fileSha256: text('file_sha256'),

    finalizedAt: instant('finalized_at'),
    cancelledAt: instant('cancelled_at'),
    cancelReason: text('cancel_reason'),
    /** R-GOBD-04: 8 years from the end of the year the receipt was finalized in. */
    retentionClass: text('retention_class').notNull().default('receipt'),
    retainUntil: date('retain_until', { mode: 'string' }),

    /** Lower-case text the list searches in: number, other side, notes, tags, descriptions. */
    searchText: text('search_text').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('receipts_workspace_status_date_idx').on(t.workspaceId, t.status, t.receiptDate, t.id),
    index('receipts_workspace_created_idx').on(t.workspaceId, t.createdAt, t.id),
    index('receipts_workspace_contact_idx').on(t.workspaceId, t.contactId),
    index('receipts_workspace_due_idx').on(t.workspaceId, t.dueDate),
    index('receipts_workspace_file_hash_idx').on(t.workspaceId, t.fileSha256),
    index('receipts_source_transaction_idx').on(t.sourceTransactionId),
    check(
      'receipts_status_check',
      sql`${t.status} in ('draft', 'open', 'partially_paid', 'paid', 'cancelled')`,
    ),
    check(
      'receipts_source_check',
      sql`${t.source} in ('upload', 'manual', 'transaction', 'self_made', 'email', 'e_invoice')`,
    ),
    check('receipts_direction_check', sql`${t.direction} in ('expense', 'income')`),
    check(
      'receipts_reverse_charge_check',
      sql`${t.reverseCharge} in ('none', 'eu', 'third_country')`,
    ),
    check('receipts_payment_method_check', sql`${t.paymentMethod} in ('bank', 'cash', 'private')`),
    check('receipts_currency_check', sql`${t.currency} = 'EUR'`),
    check('receipts_revision_check', sql`${t.revision} >= 1`),
    check('receipts_gross_check', sql`${t.grossCents} >= 0`),
    // RCP-07: the original amount comes with its currency, and that is never EUR. (A CHECK passes
    // on NULL, so every branch names what must be there.)
    check(
      'receipts_original_check',
      sql`(${t.originalAmountCents} is null and ${t.originalCurrency} is null)
        or (${t.originalAmountCents} is not null and ${t.originalCurrency} is not null
            and ${t.originalAmountCents} > 0 and ${t.originalCurrency} ~ '^[A-Z]{3}$'
            and ${t.originalCurrency} <> 'EUR')`,
    ),
    check(
      'receipts_service_period_check',
      sql`(${t.serviceDate} is null or (${t.servicePeriodStart} is null and ${t.servicePeriodEnd} is null))
        and (${t.servicePeriodStart} is null or ${t.servicePeriodEnd} is null
             or ${t.servicePeriodStart} <= ${t.servicePeriodEnd})`,
    ),
    check(
      'receipts_file_check',
      sql`(${t.fileId} is null and ${t.fileSha256} is null)
        or (${t.fileId} is not null and ${t.fileSha256} is not null
            and ${t.fileSha256} ~ '^[0-9a-f]{64}$')`,
    ),
    check(
      'receipts_self_made_check',
      sql`(${t.selfMadeOccasion} is null) = (${t.selfMadeReason} is null)`,
    ),
    check(
      'receipts_replaces_check',
      sql`${t.replacesReceiptId} is null or ${t.replacesReceiptId} <> ${t.id}`,
    ),
    // R-KU-09: without § 13b there is no base, tax or quarter.
    check(
      'receipts_rc_check',
      sql`(${t.reverseCharge} <> 'none' or (${t.rcBaseCents} is null and ${t.rcTaxCents} is null
            and ${t.rcPeriod} is null))
        and (${t.rcPeriod} is null or ${t.rcPeriod} ~ '^[0-9]{4}-Q[1-4]$')
        and (${t.rcBaseCents} is null or ${t.rcBaseCents} >= 0)
        and (${t.rcTaxCents} is null or ${t.rcTaxCents} >= 0)`,
    ),
    // R-KU-09: the entered base belongs to § 13b in foreign currency; only known assumptions.
    check(
      'receipts_rc_input_check',
      sql`${t.rcBaseInputCents} is null
        or (${t.rcBaseInputCents} >= 0 and ${t.reverseCharge} <> 'none'
            and ${t.originalAmountCents} is not null)`,
    ),
    check(
      'receipts_rc_assumptions_check',
      sql`${t.rcAssumptions} <@ ARRAY['service_date_missing', 'invoice_date_missing',
            'exchange_rate_estimated']::text[]
        and (${t.finalizedAt} is not null or cardinality(${t.rcAssumptions}) = 0)`,
    ),
    // R-BEL-05: a rate always comes with its source.
    check(
      'receipts_exchange_rate_check',
      sql`(${t.exchangeRate} is null and ${t.exchangeRateSource} is null)
        or (${t.exchangeRate} is not null and ${t.exchangeRateSource} is not null
            and ${t.exchangeRateSource} in ('estimated', 'payment')
            and ${t.originalAmountCents} is not null
            and ${t.exchangeRate} ~ '^[0-9]{1,12}\\.[0-9]{6}$')`,
    ),
    // A draft counts nowhere; a finalized receipt has everything R-BEL-03 needs.
    check('receipts_draft_check', sql`(${t.status} = 'draft') = (${t.finalizedAt} is null)`),
    check(
      'receipts_draft_empty_check',
      sql`${t.finalizedAt} is not null
        or (${t.openCents} = 0 and ${t.cancelledAt} is null and ${t.retainUntil} is null
            and ${t.rcBaseCents} is null and ${t.rcTaxCents} is null and ${t.rcPeriod} is null)`,
    ),
    check(
      'receipts_finalized_complete_check',
      sql`${t.finalizedAt} is null
        or (${t.receiptDate} is not null and ${t.counterpartyName} is not null
            and ${t.grossCents} > 0 and ${t.retainUntil} is not null
            and (${t.fileId} is not null or ${t.selfMadeReason} is not null)
            and ((${t.paymentMethod} = 'bank') = (${t.paidOn} is null))
            and (${t.reverseCharge} = 'none'
                 or (${t.direction} = 'expense' and ${t.rcBaseCents} is not null
                     and ${t.rcTaxCents} is not null and ${t.rcPeriod} is not null)))`,
    ),
    // The open amount stays between 0 and the total; "paid" means 0; cancelled has a reason.
    check('receipts_open_range_check', sql`${t.openCents} between 0 and ${t.grossCents}`),
    check('receipts_paid_check', sql`${t.status} <> 'paid' or ${t.openCents} = 0`),
    check(
      'receipts_cancelled_check',
      sql`(${t.status} = 'cancelled') = (${t.cancelledAt} is not null)
        and (${t.cancelledAt} is null or ${t.cancelReason} is not null)`,
    ),
    tenantPolicy(),
  ],
);

/** 🔒 with their receipt: no insert, update or delete once it is finalized. */
export const receiptItems = pgTable(
  'receipt_items',
  {
    id: id(),
    workspaceId: workspaceId(),
    receiptId: uuid('receipt_id')
      .notNull()
      .references(() => receipts.id),
    /** 1, 2, 3 … in the order of the form. */
    position: integer('position').notNull(),
    /** NULL only in a draft. */
    categoryId: uuid('category_id').references(() => categories.id),
    /** Gross, positive; NULL only in a draft. */
    amountCents: cents('amount_cents'),
    description: text('description'),
    /** R-BEL-10: the private part in percent and in cents (rounded once, when saved). */
    privateSharePct: integer('private_share_pct').notNull().default(0),
    privateCents: cents('private_cents').notNull().default(0),
    /** What the category asks for (R-EUR-10): `{ "occasion": "…", "participants": "…" }`. */
    details: jsonb('details')
      .notNull()
      .default(sql`'{}'::jsonb`),
    /** R-BEL-04: the tax printed on the receipt – information, never deducted. */
    statedTaxRateBp: integer('stated_tax_rate_bp'),
    statedTaxCents: cents('stated_tax_cents'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('receipt_items_receipt_position_unique').on(t.receiptId, t.position),
    index('receipt_items_workspace_idx').on(t.workspaceId, t.receiptId),
    index('receipt_items_workspace_category_idx').on(t.workspaceId, t.categoryId),
    check('receipt_items_position_check', sql`${t.position} >= 1`),
    check('receipt_items_amount_check', sql`${t.amountCents} is null or ${t.amountCents} > 0`),
    check('receipt_items_private_share_check', sql`${t.privateSharePct} between 0 and 100`),
    check(
      'receipt_items_private_cents_check',
      sql`${t.privateCents} >= 0 and ${t.privateCents} <= coalesce(${t.amountCents}, 0)
        and (${t.privateSharePct} > 0 or ${t.privateCents} = 0)`,
    ),
    check(
      'receipt_items_stated_tax_check',
      sql`(${t.statedTaxRateBp} is null and ${t.statedTaxCents} is null)
        or (${t.statedTaxRateBp} is not null and ${t.statedTaxCents} is not null
            and ${t.statedTaxRateBp} between 0 and 10000 and ${t.statedTaxCents} >= 0
            and ${t.statedTaxCents} <= coalesce(${t.amountCents}, 0))`,
    ),
    check('receipt_items_details_check', sql`jsonb_typeof(${t.details}) = 'object'`),
    tenantPolicy(),
  ],
);
