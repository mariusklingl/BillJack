import { z } from 'zod';
import {
  allocationKindSchema,
  allocationSourceSchema,
  allocationTargetTypeSchema,
  suggestionStatusSchema,
} from '../allocation.ts';
import { centsSchema, dateSchema, idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the allocation module. Every allocation and every counter-entry
// raises its own event (and so its own audit entry). No event carries names, numbers, references
// or texts – only IDs, amounts in cents, days and fixed values.

const allocationFields = {
  allocationId: idSchema,
  transactionId: idSchema.nullable(),
  targetType: allocationTargetTypeSchema,
  targetId: idSchema,
  kind: allocationKindSchema,
  amountCents: centsSchema,
  recognizedOn: dateSchema,
  source: allocationSourceSchema,
};

/** An amount was allocated (payment, refund, write-off, discount or direct booking). */
export const AllocationCreated = defineEvent(
  'allocation.created',
  1,
  z.object({ ...allocationFields, tenDayRule: z.boolean() }),
);

/** An allocation was released by a counter-entry (`allocationId` is the counter-entry). */
export const AllocationReversed = defineEvent(
  'allocation.reversed',
  1,
  z.object({ ...allocationFields, reversesAllocationId: idSchema }),
);

/**
 * The payment of a finalized receipt could not be booked automatically (R-BEL-06: cash or
 * private; RCP-09: the bank line it was made from). The receipt stays open for the work list.
 */
export const ReceiptPaymentSkipped = defineEvent(
  'allocation.receipt_payment_skipped',
  1,
  z.object({
    receiptId: idSchema,
    reason: z.enum([
      'cash_balance_negative',
      'period_locked',
      'nothing_open',
      'transaction_not_open',
      'direction_mismatch',
    ]),
  }),
);

export const RuleCreated = defineEvent(
  'allocation.rule_created',
  1,
  z.object({ ruleId: idSchema, autoApply: z.boolean() }),
);

export const RuleUpdated = defineEvent(
  'allocation.rule_updated',
  1,
  z.object({ ruleId: idSchema, autoApply: z.boolean(), active: z.boolean() }),
);

export const RuleArchived = defineEvent(
  'allocation.rule_archived',
  1,
  z.object({ ruleId: idSchema }),
);

/** Suggestions of bank lines were recomputed (counts only). */
export const SuggestionsRefreshed = defineEvent(
  'allocation.suggestions_refreshed',
  1,
  z.object({
    transactions: z.number().int().min(0),
    suggestions: z.number().int().min(0),
    autoApplied: z.number().int().min(0),
  }),
);

/** A person decided a suggestion without allocating it (accepting happens with the allocation). */
export const SuggestionDecided = defineEvent(
  'allocation.suggestion_decided',
  1,
  z.object({ suggestionId: idSchema, status: suggestionStatusSchema }),
);

/** A tax year was locked (R-ZUO-08, R-EUR-07). */
export const YearLocked = defineEvent(
  'allocation.year_locked',
  1,
  z.object({ taxYear: z.number().int() }),
);

/**
 * The consistency check found a stored open amount that does not follow from the allocations.
 * Nothing is corrected automatically.
 */
export const InconsistencyFound = defineEvent(
  'allocation.inconsistency_found',
  1,
  z.object({
    entityType: z.enum(['transaction', 'invoice', 'receipt']),
    entityId: idSchema,
    storedOpenCents: centsSchema,
    expectedOpenCents: centsSchema,
  }),
);
