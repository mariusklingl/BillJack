import { z } from 'zod';
import { transactionSchema } from './banking.ts';
import {
  centsSchema,
  dateSchema,
  ibanSchema,
  idSchema,
  instantSchema,
  nullableTextSchema,
  textSchema,
} from './common.ts';
import { receiptListItemSchema, receiptOriginalAmountSchema } from './receipts.ts';
import { DEFAULT_WRITEOFF_LIMIT_CENTS } from './settings/company.ts';

// Allocation (ALC-01 … ALC-10, R-ZUO-01 … R-ZUO-09): an amount of a bank line is linked to an
// invoice, a receipt or – without a document – a category. An allocation is never changed or
// deleted: "releasing" it writes a counter-entry (R-ZUO-06). The year of `recognizedOn` decides
// the EÜR year (R-ZUO-07); a locked year takes no new allocation and no release (R-ZUO-08).
//
// Signs: `amountCents` is a cash flow as seen from the business – positive = money in, negative =
// money out. A payment carries the sign of its bank line, a counter-entry the opposite one.
// Write-offs and discounts have no bank line and carry the sign the payment would have had.

/**
 * `payment` – a bank line settles a document (R-ZUO-03). `refund` – money flows the other way
 * (ALC-10, R-KOR-05). `writeoff` – a small rest is closed without money (R-ZUO-04). `discount` –
 * an agreed early-payment discount closes the rest of an invoice (R-ZUO-09). `direct` – a bank
 * line is booked on a category without a document (R-ZUO-05). `depreciation` – the dated yearly
 * depreciation of a fixed asset (R-AFA-02), written by the assets module, without a bank line.
 */
export const ALLOCATION_KINDS = [
  'payment',
  'refund',
  'writeoff',
  'discount',
  'direct',
  'depreciation',
] as const;
export const allocationKindSchema = z.enum(ALLOCATION_KINDS);
export type AllocationKind = z.infer<typeof allocationKindSchema>;

export const ALLOCATION_TARGET_TYPES = ['invoice', 'receipt', 'category'] as const;
export const allocationTargetTypeSchema = z.enum(ALLOCATION_TARGET_TYPES);
export type AllocationTargetType = z.infer<typeof allocationTargetTypeSchema>;

/** The two kinds of document a bank line can settle; corrections are invoices (`kind: 'correction'`). */
export const DOCUMENT_TARGET_TYPES = ['invoice', 'receipt'] as const;
export const documentTargetTypeSchema = z.enum(DOCUMENT_TARGET_TYPES);
export type DocumentTargetType = z.infer<typeof documentTargetTypeSchema>;

/**
 * Who made the allocation: a person (`manual`), a rule with `autoApply` (`rule`), a confirmed
 * suggestion (`suggestion`) or the payment method of a finalized receipt (`receipt_payment`,
 * R-BEL-06).
 */
export const ALLOCATION_SOURCES = ['manual', 'rule', 'suggestion', 'receipt_payment'] as const;
export const allocationSourceSchema = z.enum(ALLOCATION_SOURCES);
export type AllocationSource = z.infer<typeof allocationSourceSchema>;

/** `recognizedReason` of an allocation whose date the ten-day rule moved (R-EUR-06). */
export const TEN_DAY_RULE_REASON = 'ten_day_rule';

/**
 * The default limit up to which a rest can be written off (R-ZUO-04: 1,00 €). The workspace can
 * change it (`writeoffLimitCents` of the company settings); this is the value it starts with.
 */
export const WRITEOFF_LIMIT_CENTS = DEFAULT_WRITEOFF_LIMIT_CENTS;

// ── allocations ────────────────────────────────────────────────────────────────────────────

export const allocationSchema = z.object({
  id: idSchema,
  /** `null` for write-offs and discounts. */
  transactionId: idSchema.nullable(),
  targetType: allocationTargetTypeSchema,
  /** The invoice, receipt or category – exactly the one `targetType` names. */
  targetId: idSchema,
  kind: allocationKindSchema,
  /** Signed cash flow: + money in, − money out; a counter-entry has the opposite sign. */
  amountCents: centsSchema,
  /** Decides the EÜR year (R-ZUO-07). */
  recognizedOn: dateSchema,
  /** Why `recognizedOn` is not the booking day: `ten_day_rule` or a text of the user. */
  recognizedReason: z.string().nullable(),
  source: allocationSourceSchema,
  ruleId: idSchema.nullable(),
  suggestionId: idSchema.nullable(),
  /** Set on a counter-entry: the allocation it releases (R-ZUO-06). */
  reversesAllocationId: idSchema.nullable(),
  /** Set on an allocation that was released: its counter-entry. */
  reversedByAllocationId: idSchema.nullable(),
  /** The reason of a write-off or discount, or a note. */
  note: z.string().nullable(),
  createdAt: instantSchema,
});
export type Allocation = z.infer<typeof allocationSchema>;

/** Where a bank line stands after an action. */
export const allocationTransactionStateSchema = transactionSchema.pick({
  id: true,
  openCents: true,
  state: true,
});

/** The answer of every action that writes allocations. */
export const allocationResultSchema = z.object({
  allocations: z.array(allocationSchema),
  /** `null` for write-offs and discounts. */
  transaction: allocationTransactionStateSchema.nullable(),
});
export type AllocationResult = z.infer<typeof allocationResultSchema>;

/** When the allocation counts – the booking day unless given (R-ZUO-07). */
const recognitionFields = {
  /** Default: the booking day, or what the ten-day rule proposes. */
  recognizedOn: dateSchema.optional(),
  /** Needed when `recognizedOn` is not the booking day. */
  recognizedReason: textSchema(500).optional(),
  /** R-EUR-06: apply the ten-day rule to recurring receipts; `false` opts out. */
  applyTenDayRule: z.boolean().default(true),
  note: nullableTextSchema(500).default(null),
};

export const allocationTargetInputSchema = z.object({
  type: documentTargetTypeSchema,
  id: idSchema,
  /** Positive: the part of the bank line that goes to this document. */
  amountCents: centsSchema.min(1),
  /**
   * R-BEL-05, receipts in foreign currency only: the person confirms that this payment settles the
   * receipt completely. Booked is the EUR amount of the payment – it may differ from the EUR amount
   * entered on the receipt, which then has nothing open (no rest from the rate, no write-off).
   * Receipts in EUR stay capped at their open amount.
   */
  paidInFull: z.boolean().optional(),
});
export type AllocationTargetInput = z.infer<typeof allocationTargetInputSchema>;

/**
 * `POST /allocation/allocations` – a bank line settles one or several documents (ALC-03). Each
 * target becomes its own allocation; `payment` or `refund` follows from the directions
 * (R-ZUO-03).
 */
export const allocateRequestSchema = z
  .object({
    transactionId: idSchema,
    targets: z.array(allocationTargetInputSchema).min(1).max(20),
    /** The suggestion this allocation confirms; it is marked accepted. */
    suggestionId: idSchema.optional(),
    ...recognitionFields,
  })
  .superRefine((value, ctx) => {
    const seen = new Set<string>();
    value.targets.forEach((target, index) => {
      if (seen.has(target.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['targets', index, 'id'],
          message: 'Duplicate target',
        });
      }
      seen.add(target.id);
    });
  });
export type AllocateRequest = z.infer<typeof allocateRequestSchema>;

/** `POST /allocation/allocations/direct` – a bank line booked on a category (R-ZUO-05). */
export const directBookingRequestSchema = z.object({
  transactionId: idSchema,
  categoryId: idSchema,
  /** Positive; default: everything still open on the bank line. */
  amountCents: centsSchema.min(1).optional(),
  suggestionId: idSchema.optional(),
  ...recognitionFields,
});
export type DirectBookingRequest = z.infer<typeof directBookingRequestSchema>;

/**
 * `POST /allocation/allocations/close` – the rest of a document is closed without money:
 * `writeoff` up to the limit of the settings (`WRITEOFF_LIMIT_CENTS` by default, R-ZUO-04,
 * invoices and receipts), `discount` for an agreed early-payment discount of an invoice
 * (R-ZUO-09). The reason is required.
 */
/**
 * R-ZUO-09: the largest discount, in basis points of the gross amount of the invoice (10 %). A
 * business decision of BillJack, not a legal limit: above it the rest is no discount but a
 * correction of the invoice or a write-off.
 */
export const MAX_DISCOUNT_BP = 1000;

export const closeRestRequestSchema = z.object({
  target: z.object({ type: documentTargetTypeSchema, id: idSchema }),
  kind: z.enum(['writeoff', 'discount']),
  reason: textSchema(500),
  /** Default: today. Decides only which year must be open. */
  on: dateSchema.optional(),
});
export type CloseRestRequest = z.infer<typeof closeRestRequestSchema>;

/** `POST /allocation/allocations/:id/reverse` – releases an allocation by a counter-entry. */
export const reverseAllocationRequestSchema = z.object({
  reason: nullableTextSchema(500).default(null),
});
export type ReverseAllocationRequest = z.infer<typeof reverseAllocationRequestSchema>;

/** `GET /allocation/allocations?…` – exactly one of the three. */
export const allocationListQuerySchema = z
  .object({
    transactionId: idSchema.optional(),
    invoiceId: idSchema.optional(),
    receiptId: idSchema.optional(),
  })
  .refine(
    (value) =>
      [value.transactionId, value.invoiceId, value.receiptId].filter((id) => id !== undefined)
        .length === 1,
    {
      path: ['transactionId'],
      message: 'Expected exactly one of transactionId, invoiceId, receiptId',
    },
  );
export type AllocationListQuery = z.infer<typeof allocationListQuerySchema>;

export const allocationListResponseSchema = z.object({ items: z.array(allocationSchema) });

// ── suggestions ────────────────────────────────────────────────────────────────────────────

/** The capabilities (AI docking points) whose results land in `suggestions`. */
export const SUGGESTION_CAPABILITIES = ['match', 'categorize'] as const;
export const suggestionCapabilitySchema = z.enum(SUGGESTION_CAPABILITIES);
export type SuggestionCapability = z.infer<typeof suggestionCapabilitySchema>;

/** `rule` for the rule-based first version; `model:<id>` for a later AI provider. */
export const suggestionSourceSchema = z.string().regex(/^(rule|model:[a-z0-9][a-z0-9._:-]{0,79})$/);

export const SUGGESTION_STATUSES = ['open', 'accepted', 'rejected', 'expired'] as const;
export const suggestionStatusSchema = z.enum(SUGGESTION_STATUSES);
export type SuggestionStatus = z.infer<typeof suggestionStatusSchema>;

/**
 * The fixed signals of the rule-based scoring (docs/business-rules.md, "Vorschlags-Bewertung").
 * A suggestion lists them as its reasons – codes, never texts with user data.
 */
export const MATCH_SIGNALS = [
  'number_in_reference',
  'amount_exact',
  'amount_within_tolerance',
  'iban_matches_contact',
  'name_similar',
  'original_amount_matches',
  'date_close',
  'combination_sum',
  'rule_matches',
] as const;
export const matchSignalSchema = z.enum(MATCH_SIGNALS);
export type MatchSignal = z.infer<typeof matchSignalSchema>;

export const matchReasonSchema = z.object({
  code: matchSignalSchema,
  points: z.number().int().min(0),
});
export type MatchReason = z.infer<typeof matchReasonSchema>;

/** ≥ 80 points `sure`, 40–79 `likely`, below `weak` (search only). */
export const MATCH_TIERS = ['sure', 'likely', 'weak'] as const;
export const matchTierSchema = z.enum(MATCH_TIERS);
export type MatchTier = z.infer<typeof matchTierSchema>;

export const suggestionProposalSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('match'),
    targets: z.array(allocationTargetInputSchema).min(1).max(20),
  }),
  z.object({
    kind: z.literal('direct'),
    categoryId: idSchema,
    ruleId: idSchema.nullable(),
  }),
]);
export type SuggestionProposal = z.infer<typeof suggestionProposalSchema>;

export const suggestionSchema = z.object({
  id: idSchema,
  capability: suggestionCapabilitySchema,
  source: suggestionSourceSchema,
  /** 0–100: the points, capped at 100. */
  confidence: z.number().int().min(0).max(100),
  tier: matchTierSchema,
  subjectType: z.literal('transaction'),
  subjectId: idSchema,
  proposal: suggestionProposalSchema,
  reasons: z.array(matchReasonSchema),
  /** Sure, exact amount and exactly one document number in the reference (ALC-07). */
  bulkConfirmable: z.boolean(),
  status: suggestionStatusSchema,
  createdAt: instantSchema,
  decidedAt: instantSchema.nullable(),
});
export type Suggestion = z.infer<typeof suggestionSchema>;

export const suggestionListResponseSchema = z.object({ items: z.array(suggestionSchema) });

/** `POST /allocation/suggestions/refresh` – recompute the suggestions of open bank lines. */
export const refreshSuggestionsRequestSchema = z.object({
  /** Default: every open bank line (at most 500, newest first). */
  transactionIds: z.array(idSchema).min(1).max(500).optional(),
});
export const refreshSuggestionsResponseSchema = z.object({
  transactions: z.number().int().min(0),
  suggestions: z.number().int().min(0),
  /** Bank lines a rule with `autoApply` booked. */
  autoApplied: z.number().int().min(0),
});
export type RefreshSuggestionsResponse = z.infer<typeof refreshSuggestionsResponseSchema>;

/** `POST /allocation/suggestions/confirm` – confirm sure matches at once (ALC-07). */
export const confirmSuggestionsRequestSchema = z.object({
  suggestionIds: z.array(idSchema).min(1).max(100),
});

/** Why a suggestion of a bulk confirmation was left out. */
export const CONFIRM_SKIP_REASONS = [
  'not_found',
  'not_open',
  'not_bulk_confirmable',
  'transaction_changed',
  'document_changed',
  'period_locked',
] as const;
export const confirmSuggestionsResponseSchema = z.object({
  allocations: z.array(allocationSchema),
  skipped: z.array(z.object({ suggestionId: idSchema, reason: z.enum(CONFIRM_SKIP_REASONS) })),
});
export type ConfirmSuggestionsResponse = z.infer<typeof confirmSuggestionsResponseSchema>;

// ── candidates (search on the right side of the workbench) ─────────────────────────────────

export const candidateQuerySchema = z.object({
  transactionId: idSchema,
  /** Words that must occur in number or counterparty. */
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const matchCandidateSchema = z.object({
  type: documentTargetTypeSchema,
  id: idSchema,
  /** An invoice of `kind: 'correction'` that owes a refund. */
  isCorrection: z.boolean(),
  number: z.string().nullable(),
  contactId: idSchema.nullable(),
  counterpartyName: z.string().nullable(),
  documentDate: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  grossCents: centsSchema,
  /** What can still be paid (or refunded), positive. */
  openCents: centsSchema,
  /**
   * A receipt in foreign currency: its amount as printed. Its payment may differ from `openCents`
   * when the person confirms it as paid in full (`paidInFull`, R-BEL-05).
   */
  original: receiptOriginalAmountSchema.nullable().optional(),
  /** What a payment of this bank line would be: `payment` or `refund`. */
  kind: z.enum(['payment', 'refund']),
  confidence: z.number().int().min(0).max(100),
  tier: matchTierSchema,
  reasons: z.array(matchReasonSchema),
});
export type MatchCandidate = z.infer<typeof matchCandidateSchema>;

export const candidateListResponseSchema = z.object({ items: z.array(matchCandidateSchema) });

// ── rules (ALC-08) ─────────────────────────────────────────────────────────────────────────

/** No free expressions, no regular expressions of the user – fixed operators only. */
export const ruleConditionSchema = z.discriminatedUnion('field', [
  z.object({
    field: z.enum(['counterparty_name', 'reference']),
    op: z.enum(['contains', 'starts_with']),
    value: textSchema(200),
  }),
  z.object({ field: z.literal('counterparty_iban'), op: z.literal('is'), value: ibanSchema }),
  z
    .object({
      field: z.literal('amount'),
      op: z.literal('between'),
      /** Of the absolute amount, in cents. */
      minCents: centsSchema.min(0),
      maxCents: centsSchema.min(0),
    })
    .refine((value) => value.minCents <= value.maxCents, {
      path: ['maxCents'],
      message: 'Expected maxCents >= minCents',
    }),
  z.object({ field: z.literal('direction'), op: z.literal('is'), value: z.enum(['in', 'out']) }),
]);
export type RuleCondition = z.infer<typeof ruleConditionSchema>;

/** Every condition must hold. */
export const ruleConditionsSchema = z.object({
  all: z.array(ruleConditionSchema).min(1).max(10),
});
export type RuleConditions = z.infer<typeof ruleConditionsSchema>;

/** `direct`: book on a category (private deposits and withdrawals too). `contact`: prefer its documents. */
export const ruleActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('direct'), categoryId: idSchema }),
  z.object({ kind: z.literal('contact'), contactId: idSchema }),
]);
export type RuleAction = z.infer<typeof ruleActionSchema>;

/**
 * `POST /allocation/rules` and `PUT /allocation/rules/:id`. `autoApply` books without asking –
 * only for `direct` on a category that allows direct booking (R-ZUO-05).
 */
export const ruleInputSchema = z
  .object({
    name: textSchema(120),
    /** Lower runs first. */
    priority: z.number().int().min(0).max(1000).default(100),
    conditions: ruleConditionsSchema,
    action: ruleActionSchema,
    autoApply: z.boolean().default(false),
    active: z.boolean().default(true),
  })
  .refine((value) => !value.autoApply || value.action.kind === 'direct', {
    path: ['autoApply'],
    message: 'Only a direct booking can be applied automatically',
  });
export type RuleInput = z.infer<typeof ruleInputSchema>;

export const allocationRuleSchema = z.object({
  id: idSchema,
  name: z.string(),
  priority: z.number().int(),
  conditions: ruleConditionsSchema,
  action: ruleActionSchema,
  autoApply: z.boolean(),
  active: z.boolean(),
  hitCount: z.number().int().min(0),
  lastHitAt: instantSchema.nullable(),
  archivedAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type AllocationRule = z.infer<typeof allocationRuleSchema>;

export const ruleListResponseSchema = z.object({ items: z.array(allocationRuleSchema) });

/** `GET /allocation/allocations/:id/rule-draft` – a rule prefilled from an allocation (ALC-08). */
export const ruleDraftResponseSchema = z.object({
  name: z.string(),
  priority: z.number().int(),
  conditions: ruleConditionsSchema,
  action: ruleActionSchema,
  autoApply: z.boolean(),
  active: z.boolean(),
});
export type RuleDraft = z.infer<typeof ruleDraftResponseSchema>;

// ── work lists (ALC-09) ────────────────────────────────────────────────────────────────────

export const worklistQuerySchema = z
  .object({ from: dateSchema.optional(), to: dateSchema.optional() })
  .refine((value) => !value.from || !value.to || value.from <= value.to, {
    path: ['to'],
    message: 'Expected to >= from',
  });
export type WorklistQuery = z.infer<typeof worklistQuerySchema>;

/** `GET /allocation/worklists/transactions` – bank lines with something left to allocate. */
export const unallocatedTransactionsResponseSchema = z.object({
  items: z.array(transactionSchema),
});
/** `GET /allocation/worklists/receipts` – finalized receipts with something left to pay. */
export const unpaidReceiptsResponseSchema = z.object({ items: z.array(receiptListItemSchema) });

// ── year lock (R-ZUO-08) ───────────────────────────────────────────────────────────────────

export const periodLockSchema = z.object({
  taxYear: z.number().int(),
  lockedAt: instantSchema,
});
export type PeriodLock = z.infer<typeof periodLockSchema>;

export const periodLockListResponseSchema = z.object({ items: z.array(periodLockSchema) });

// ── for the EÜR ─────────────────────────────────────────────────────────

/**
 * One group of `sumByCategory` (allocation `public.ts`): what flowed in a period, by origin.
 * Write-offs and discounts are left out – they have no EÜR effect (R-ZUO-04, R-ZUO-09).
 *
 * - `invoice`: payments of invoices (`euer.be.ku`), `correction`: refunds paid back on
 *   corrections (negative), each with `taxableDomestic` of the document (R-EUR-03, R-KU-10).
 * - `receipt`: payments (and refunds) of receipts, split on the items' categories; the private
 *   share of an item (R-BEL-10) is in `privateCents`, not in `amountCents`.
 * - `direct`: direct bookings on the category.
 *
 * `privateAccountCents` is the part that ran over the payment account "Privat bezahlt"
 * (R-BEL-07): positive = a deposit (an expense paid from private money), negative = a withdrawal.
 */
export const allocationSumRowSchema = z.object({
  origin: z.enum(['invoice', 'correction', 'receipt', 'direct']),
  categoryId: idSchema.nullable(),
  taxableDomestic: z.boolean().nullable(),
  /** Signed cash flow of the business part. */
  amountCents: centsSchema,
  /** Signed cash flow of the private share of receipt items. */
  privateCents: centsSchema,
  privateAccountCents: centsSchema,
});
export type AllocationSumRow = z.infer<typeof allocationSumRowSchema>;

// ── errors ─────────────────────────────────────────────────────────────────────────────────

export const ALLOCATION_ERROR_CODES = [
  /** 409 – more than is open on the bank line (R-ZUO-02); `details.openCents`. */
  'ALLOCATION_EXCEEDS_TRANSACTION',
  /** 409 – more than is open on the document; `details` = `{targetId, openCents}`. */
  'ALLOCATION_EXCEEDS_DOCUMENT',
  /** 422 – money in on an expense, money out on an invoice …; `details.targetId` (R-ZUO-03). */
  'ALLOCATION_DIRECTION_MISMATCH',
  /** 409 – the document is a draft, cancelled or has nothing open; `details.targetId`. */
  'ALLOCATION_TARGET_NOT_OPEN',
  /** 409 – the bank line is ignored or completely allocated. */
  'ALLOCATION_TRANSACTION_NOT_OPEN',
  /** 409 – the year of `recognizedOn` is locked (R-ZUO-08); `details.taxYear`. */
  'ALLOCATION_PERIOD_LOCKED',
  /** 409 – the allocation was already released. */
  'ALLOCATION_ALREADY_REVERSED',
  /** 409 – a counter-entry cannot be released. */
  'ALLOCATION_IS_REVERSAL',
  /** 422 – the category does not allow direct booking (R-ZUO-05). */
  'ALLOCATION_DIRECT_NOT_ALLOWED',
  /** 422 – the rest is above the write-off limit (R-ZUO-04); `details` = `{limitCents, restCents}`. */
  'ALLOCATION_WRITEOFF_LIMIT',
  /** 409 – the refund is larger than what was paid on the receipt; `details.paidCents`. */
  'ALLOCATION_REFUND_EXCEEDS_PAID',
  /** 409 – the suggestion was already decided or does not belong to the bank line. */
  'ALLOCATION_SUGGESTION_NOT_OPEN',
  /**
   * 422 – a discount without a payment on the invoice, or above `MAX_DISCOUNT_BP` of its gross
   * amount (R-ZUO-09); `details` = `{reason, limitCents, restCents}` – correct the invoice or
   * write the rest off instead.
   */
  'ALLOCATION_DISCOUNT_NOT_ALLOWED',
] as const;
export type AllocationErrorCode = (typeof ALLOCATION_ERROR_CODES)[number];

export const allocationExceedsTransactionDetailsSchema = z.object({ openCents: centsSchema });
export const allocationExceedsDocumentDetailsSchema = z.object({
  targetId: idSchema,
  openCents: centsSchema,
});
export const allocationTargetDetailsSchema = z.object({ targetId: idSchema });
export const allocationPeriodLockedDetailsSchema = z.object({ taxYear: z.number().int() });
export const allocationWriteoffLimitDetailsSchema = z.object({
  limitCents: centsSchema,
  restCents: centsSchema,
});
export const allocationRefundExceedsPaidDetailsSchema = z.object({ paidCents: centsSchema });
export const allocationDiscountNotAllowedDetailsSchema = z.object({
  /** `no_payment`: nothing was paid on the invoice; `above_limit`: the rest is too large. */
  reason: z.enum(['no_payment', 'above_limit']),
  /** The largest discount the invoice takes (`MAX_DISCOUNT_BP` of its gross amount). */
  limitCents: centsSchema,
  /** The rest the discount would close. */
  restCents: centsSchema,
});
