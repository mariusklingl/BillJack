// Tables of the allocation module (docs/data-model.md §6, §7, `suggestions` in §2). Only
// `apps/api/src/modules/allocation` reads and writes them. 🔒 An allocation is written once and
// never changed or deleted – releasing it is a counter-entry (R-ZUO-06). The guards in migration
// `allocation_guards` also enforce: the sum on a bank line stays within its amount (R-ZUO-02),
// nothing goes into a locked year (R-ZUO-08), a counter-entry mirrors its allocation exactly, a
// decided suggestion and a year lock stay as they are.
import {
  ALLOCATION_KINDS,
  ALLOCATION_SOURCES,
  ALLOCATION_TARGET_TYPES,
  SUGGESTION_CAPABILITIES,
  SUGGESTION_STATUSES,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { paymentAccounts, transactions } from './banking.ts';
import { categories } from './categories.ts';
import { users, workspaces } from './identity.ts';
import { invoices } from './invoices.ts';
import { receipts } from './receipts.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const cents = (name: string) => bigint(name, { mode: 'number' });

/** "If … then category / contact" (ALC-08). Conditions and action are validated JSON. */
export const allocationRules = pgTable(
  'allocation_rules',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    /** Lower runs first. */
    priority: integer('priority').notNull().default(100),
    /** `ruleConditionsSchema` of the contract: fixed operators, no expressions. */
    conditions: jsonb('conditions').notNull(),
    /** `ruleActionSchema` of the contract. */
    action: jsonb('action').notNull(),
    /** Books without asking – only a direct booking (R-ZUO-05). */
    autoApply: boolean('auto_apply').notNull().default(false),
    hitCount: integer('hit_count').notNull().default(0),
    lastHitAt: instant('last_hit_at'),
    active: boolean('active').notNull().default(true),
    archivedAt: instant('archived_at'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('allocation_rules_workspace_priority_idx').on(t.workspaceId, t.priority, t.createdAt),
    check('allocation_rules_priority_check', sql`${t.priority} between 0 and 1000`),
    check('allocation_rules_hit_count_check', sql`${t.hitCount} >= 0`),
    check(
      'allocation_rules_json_check',
      sql`jsonb_typeof(${t.conditions}) = 'object' and jsonb_typeof(${t.action}) = 'object'`,
    ),
    check(
      'allocation_rules_auto_apply_check',
      sql`not ${t.autoApply} or (${t.action} ->> 'kind') = 'direct'`,
    ),
    tenantPolicy(),
  ],
);

/**
 * Results of a capability (`MatchSuggester`, `Categorizer`) waiting for a decision. The decision
 * is kept: it is the learning base for rules and prompts later (docs/architecture.md §7).
 */
export const suggestions = pgTable(
  'suggestions',
  {
    id: id(),
    workspaceId: workspaceId(),
    capability: text('capability', { enum: SUGGESTION_CAPABILITIES }).notNull(),
    /** `rule` or `model:<id>`. */
    source: text('source').notNull(),
    /** 0–100. */
    confidence: smallint('confidence').notNull(),
    subjectType: text('subject_type', { enum: ['transaction'] }).notNull(),
    subjectId: uuid('subject_id').notNull(),
    /** `suggestionProposalSchema` of the contract. */
    proposal: jsonb('proposal').notNull(),
    /** Identifies the same proposal across refreshes (targets or category). */
    proposalKey: text('proposal_key').notNull(),
    /** The signals as `[{code, points}]` – fixed codes, no texts. */
    reason: jsonb('reason').notNull(),
    bulkConfirmable: boolean('bulk_confirmable').notNull().default(false),
    status: text('status', { enum: SUGGESTION_STATUSES }).notNull().default('open'),
    decidedAt: instant('decided_at'),
    decidedBy: uuid('decided_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    index('suggestions_workspace_subject_idx').on(
      t.workspaceId,
      t.subjectType,
      t.subjectId,
      t.status,
    ),
    uniqueIndex('suggestions_open_proposal_unique')
      .on(t.workspaceId, t.subjectType, t.subjectId, t.capability, t.proposalKey)
      .where(sql`${t.status} = 'open'`),
    check('suggestions_capability_check', sql`${t.capability} in ('match', 'categorize')`),
    check(
      'suggestions_source_check',
      sql`${t.source} ~ '^(rule|model:[a-z0-9][a-z0-9._:-]{0,79})$'`,
    ),
    check('suggestions_confidence_check', sql`${t.confidence} between 0 and 100`),
    check('suggestions_subject_type_check', sql`${t.subjectType} in ('transaction')`),
    check(
      'suggestions_status_check',
      sql`${t.status} in ('open', 'accepted', 'rejected', 'expired')`,
    ),
    check(
      'suggestions_json_check',
      sql`jsonb_typeof(${t.proposal}) = 'object' and jsonb_typeof(${t.reason}) = 'array'`,
    ),
    // Decided means: with the moment of the decision.
    check('suggestions_decided_check', sql`(${t.status} = 'open') = (${t.decidedAt} is null)`),
    tenantPolicy(),
  ],
);

/** 🔒 An amount of a bank line ↔ an invoice, a receipt or a category. Insert only. */
export const allocations = pgTable(
  'allocations',
  {
    id: id(),
    workspaceId: workspaceId(),
    /** NULL only for `writeoff`, `discount` and `depreciation`. */
    transactionId: uuid('transaction_id').references(() => transactions.id),
    /** The payment account of the bank line (copied; the guard checks it): R-BEL-07 needs it. */
    accountId: uuid('account_id').references(() => paymentAccounts.id),
    targetType: text('target_type', { enum: ALLOCATION_TARGET_TYPES }).notNull(),
    invoiceId: uuid('invoice_id').references(() => invoices.id),
    receiptId: uuid('receipt_id').references(() => receipts.id),
    categoryId: uuid('category_id').references(() => categories.id),
    /** Signed cash flow: + in, − out; a counter-entry has the opposite sign. */
    amountCents: cents('amount_cents').notNull(),
    kind: text('kind', { enum: ALLOCATION_KINDS }).notNull(),
    /** Decides the EÜR year (R-ZUO-07). */
    recognizedOn: date('recognized_on', { mode: 'string' }).notNull(),
    /** `ten_day_rule` or a text of the user; needed when `recognized_on` ≠ booking day. */
    recognizedReason: text('recognized_reason'),
    source: text('source', { enum: ALLOCATION_SOURCES }).notNull().default('manual'),
    ruleId: uuid('rule_id').references(() => allocationRules.id),
    suggestionId: uuid('suggestion_id').references(() => suggestions.id),
    /** A counter-entry points to the allocation it releases (R-ZUO-06). */
    reversesAllocationId: uuid('reverses_allocation_id').references(
      (): AnyPgColumn => allocations.id,
    ),
    /** The reason of a write-off or discount, or a note. */
    note: text('note'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('allocations_workspace_transaction_idx').on(t.workspaceId, t.transactionId),
    index('allocations_workspace_invoice_idx').on(t.workspaceId, t.invoiceId),
    index('allocations_workspace_receipt_idx').on(t.workspaceId, t.receiptId),
    index('allocations_workspace_recognized_idx').on(t.workspaceId, t.recognizedOn),
    // An allocation is released at most once.
    uniqueIndex('allocations_reverses_unique')
      .on(t.reversesAllocationId)
      .where(sql`${t.reversesAllocationId} is not null`),
    // R-BEL-06: a receipt's payment method books its payment once.
    uniqueIndex('allocations_receipt_payment_unique')
      .on(t.receiptId)
      .where(sql`${t.source} = 'receipt_payment' and ${t.reversesAllocationId} is null`),
    check(
      'allocations_target_type_check',
      sql`${t.targetType} in ('invoice', 'receipt', 'category')`,
    ),
    check(
      'allocations_kind_check',
      sql`${t.kind} in ('payment', 'refund', 'writeoff', 'discount', 'direct', 'depreciation')`,
    ),
    check(
      'allocations_source_check',
      sql`${t.source} in ('manual', 'rule', 'suggestion', 'receipt_payment')`,
    ),
    // R-ZUO-01: exactly the one target `target_type` names.
    check(
      'allocations_target_check',
      sql`(${t.targetType} = 'invoice' and ${t.invoiceId} is not null and ${t.receiptId} is null and ${t.categoryId} is null)
        or (${t.targetType} = 'receipt' and ${t.receiptId} is not null and ${t.invoiceId} is null and ${t.categoryId} is null)
        or (${t.targetType} = 'category' and ${t.categoryId} is not null and ${t.invoiceId} is null and ${t.receiptId} is null)`,
    ),
    // Which kind goes with which target, and which kinds have a bank line.
    check(
      'allocations_kind_target_check',
      sql`(${t.kind} in ('payment', 'refund') and ${t.targetType} in ('invoice', 'receipt') and ${t.transactionId} is not null)
        or (${t.kind} = 'writeoff' and ${t.targetType} in ('invoice', 'receipt') and ${t.transactionId} is null)
        or (${t.kind} = 'discount' and ${t.targetType} = 'invoice' and ${t.transactionId} is null)
        or (${t.kind} = 'direct' and ${t.targetType} = 'category' and ${t.transactionId} is not null)
        or (${t.kind} = 'depreciation' and ${t.targetType} = 'category' and ${t.transactionId} is null)`,
    ),
    check(
      'allocations_account_check',
      sql`(${t.transactionId} is null) = (${t.accountId} is null)`,
    ),
    check('allocations_amount_check', sql`${t.amountCents} <> 0`),
    check(
      'allocations_reason_check',
      sql`${t.recognizedReason} is null or length(${t.recognizedReason}) between 1 and 500`,
    ),
    check(
      'allocations_source_ref_check',
      sql`(${t.source} <> 'rule' or ${t.ruleId} is not null)
        and (${t.source} <> 'suggestion' or ${t.suggestionId} is not null)`,
    ),
    // A write-off or discount names its reason (R-ZUO-04, R-ZUO-09).
    check(
      'allocations_close_reason_check',
      sql`${t.kind} not in ('writeoff', 'discount') or ${t.reversesAllocationId} is not null
        or (${t.note} is not null and length(${t.note}) between 1 and 500)`,
    ),
    tenantPolicy(),
  ],
);

/** 🔒 A locked tax year (R-ZUO-08, R-EUR-07). There is no unlocking. */
export const periodLocks = pgTable(
  'period_locks',
  {
    workspaceId: workspaceId(),
    taxYear: integer('tax_year').notNull(),
    lockedAt: instant('locked_at').notNull().defaultNow(),
    lockedBy: uuid('locked_by').references(() => users.id),
  },
  (t) => [
    primaryKey({ name: 'period_locks_pkey', columns: [t.workspaceId, t.taxYear] }),
    check('period_locks_year_check', sql`${t.taxYear} between 2000 and 2100`),
    tenantPolicy(),
  ],
);
