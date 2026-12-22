// The only place with database access of the allocation module: allocations, rules, suggestions
// and year locks. Every query filters by the workspace of the context; row-level security is the
// second line. Allocations are only ever inserted – the trigger of migration `allocation_guards`
// refuses any change (R-ZUO-06).
import { schema } from '@billjack/db';
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { allocations, allocationRules, suggestions, periodLocks } = schema;

export type AllocationRow = typeof allocations.$inferSelect;
export type AllocationValues = Omit<
  typeof allocations.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'createdBy'
>;
export type RuleRow = typeof allocationRules.$inferSelect;
export type RuleValues = Pick<
  typeof allocationRules.$inferInsert,
  'name' | 'priority' | 'conditions' | 'action' | 'autoApply' | 'active'
>;
export type SuggestionRow = typeof suggestions.$inferSelect;
export type SuggestionValues = Pick<
  typeof suggestions.$inferInsert,
  | 'capability'
  | 'source'
  | 'confidence'
  | 'subjectId'
  | 'proposal'
  | 'proposalKey'
  | 'reason'
  | 'bulkConfirmable'
>;

const actorId = (ctx: Ctx): string | null => (ctx.actor.kind === 'job' ? null : ctx.actor.userId);

// ── allocations ─────────────────────────────────────────────────────────────────────────────

export async function insertAllocation(ctx: Ctx, values: AllocationValues): Promise<AllocationRow> {
  const [row] = await ctx.db
    .insert(allocations)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning();
  if (!row) throw new Error('Allocation was not inserted');
  return row;
}

export async function findAllocation(ctx: Ctx, id: string): Promise<AllocationRow | null> {
  const [row] = await ctx.db
    .select()
    .from(allocations)
    .where(and(eq(allocations.workspaceId, ctx.workspaceId), eq(allocations.id, id)))
    .limit(1);
  return row ?? null;
}

/** The counter-entry of an allocation, if it was released. */
export async function findReversalOf(ctx: Ctx, id: string): Promise<AllocationRow | null> {
  const [row] = await ctx.db
    .select()
    .from(allocations)
    .where(
      and(eq(allocations.workspaceId, ctx.workspaceId), eq(allocations.reversesAllocationId, id)),
    )
    .limit(1);
  return row ?? null;
}

export type AllocationOwner =
  | { readonly transactionId: string }
  | { readonly invoiceId: string }
  | { readonly receiptId: string };

/** All allocations of a bank line, invoice or receipt – counter-entries included, oldest first. */
export function allocationsOf(ctx: Ctx, owner: AllocationOwner): Promise<AllocationRow[]> {
  const column =
    'transactionId' in owner
      ? eq(allocations.transactionId, owner.transactionId)
      : 'invoiceId' in owner
        ? eq(allocations.invoiceId, owner.invoiceId)
        : eq(allocations.receiptId, owner.receiptId);
  return ctx.db
    .select()
    .from(allocations)
    .where(and(eq(allocations.workspaceId, ctx.workspaceId), column))
    .orderBy(asc(allocations.createdAt), asc(allocations.id));
}

/** Allocations recognized in the period that have an EÜR effect (no write-offs, no discounts). */
export function allocationsRecognizedBetween(
  ctx: Ctx,
  from: string,
  to: string,
): Promise<AllocationRow[]> {
  return ctx.db
    .select()
    .from(allocations)
    .where(
      and(
        eq(allocations.workspaceId, ctx.workspaceId),
        gte(allocations.recognizedOn, from),
        lte(allocations.recognizedOn, to),
        inArray(allocations.kind, ['payment', 'refund', 'direct']),
      ),
    )
    .orderBy(asc(allocations.recognizedOn), asc(allocations.id));
}

/** Depreciation allocations (counter-entries included), optionally recognized in a period. */
export function depreciationsBetween(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string } | null,
): Promise<AllocationRow[]> {
  return ctx.db
    .select()
    .from(allocations)
    .where(
      and(
        eq(allocations.workspaceId, ctx.workspaceId),
        eq(allocations.kind, 'depreciation'),
        ...(period
          ? [gte(allocations.recognizedOn, period.from), lte(allocations.recognizedOn, period.to)]
          : []),
      ),
    )
    .orderBy(asc(allocations.recognizedOn), asc(allocations.id));
}

export interface AllocatedSum {
  readonly id: string;
  /** Signed sum of all allocations (counter-entries included). */
  readonly sumCents: number;
}

/** Per bank line, invoice or receipt: what is allocated, for the consistency check. */
export async function allocatedSums(
  ctx: Ctx,
  by: 'transaction' | 'invoice' | 'receipt',
): Promise<AllocatedSum[]> {
  const column =
    by === 'transaction'
      ? allocations.transactionId
      : by === 'invoice'
        ? allocations.invoiceId
        : allocations.receiptId;
  const kinds =
    by === 'transaction' ? ['payment', 'refund', 'direct'] : ['payment', 'writeoff', 'discount'];
  const rows = await ctx.db
    .select({
      id: column,
      sumCents: sql<string>`sum(${allocations.amountCents})`.mapWith(Number),
    })
    .from(allocations)
    .where(
      and(
        eq(allocations.workspaceId, ctx.workspaceId),
        sql`${column} is not null`,
        inArray(allocations.kind, kinds as ('payment' | 'refund' | 'direct')[]),
      ),
    )
    .groupBy(column);
  return rows.flatMap((row) => (row.id === null ? [] : [{ id: row.id, sumCents: row.sumCents }]));
}

// ── rules ───────────────────────────────────────────────────────────────────────────────────

const ruleIs = (ctx: Ctx, id: string) =>
  and(eq(allocationRules.workspaceId, ctx.workspaceId), eq(allocationRules.id, id));

export async function insertRule(ctx: Ctx, values: RuleValues): Promise<RuleRow> {
  const [row] = await ctx.db
    .insert(allocationRules)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning();
  if (!row) throw new Error('Rule was not inserted');
  return row;
}

export async function findRule(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<RuleRow | null> {
  const query = ctx.db.select().from(allocationRules).where(ruleIs(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function updateRule(
  ctx: Ctx,
  id: string,
  values: Partial<RuleValues> & { archivedAt?: Date },
): Promise<void> {
  await ctx.db.update(allocationRules).set(values).where(ruleIs(ctx, id));
}

/** One more hit of a rule (it booked or its suggestion was confirmed). */
export async function countRuleHit(ctx: Ctx, id: string): Promise<void> {
  await ctx.db
    .update(allocationRules)
    .set({ hitCount: sql`${allocationRules.hitCount} + 1`, lastHitAt: ctx.clock.now() })
    .where(ruleIs(ctx, id));
}

/** Rules that are not archived, in order of priority; only active ones on request. */
export function listRules(ctx: Ctx, options: { activeOnly?: boolean } = {}): Promise<RuleRow[]> {
  return ctx.db
    .select()
    .from(allocationRules)
    .where(
      and(
        eq(allocationRules.workspaceId, ctx.workspaceId),
        isNull(allocationRules.archivedAt),
        options.activeOnly ? eq(allocationRules.active, true) : undefined,
      ),
    )
    .orderBy(
      asc(allocationRules.priority),
      asc(allocationRules.createdAt),
      asc(allocationRules.id),
    );
}

// ── suggestions ─────────────────────────────────────────────────────────────────────────────

const suggestionIs = (ctx: Ctx, id: string) =>
  and(eq(suggestions.workspaceId, ctx.workspaceId), eq(suggestions.id, id));

export async function findSuggestion(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<SuggestionRow | null> {
  const query = ctx.db.select().from(suggestions).where(suggestionIs(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Open suggestions of a bank line, best first. */
export function openSuggestionsOf(ctx: Ctx, transactionId: string): Promise<SuggestionRow[]> {
  return ctx.db
    .select()
    .from(suggestions)
    .where(
      and(
        eq(suggestions.workspaceId, ctx.workspaceId),
        eq(suggestions.subjectType, 'transaction'),
        eq(suggestions.subjectId, transactionId),
        eq(suggestions.status, 'open'),
      ),
    )
    .orderBy(desc(suggestions.confidence), asc(suggestions.createdAt), asc(suggestions.id));
}

export async function insertSuggestion(ctx: Ctx, values: SuggestionValues): Promise<void> {
  await ctx.db
    .insert(suggestions)
    .values({ ...values, workspaceId: ctx.workspaceId, subjectType: 'transaction' });
}

export async function rescoreSuggestion(
  ctx: Ctx,
  id: string,
  values: Pick<SuggestionValues, 'confidence' | 'reason' | 'bulkConfirmable'>,
): Promise<void> {
  await ctx.db.update(suggestions).set(values).where(suggestionIs(ctx, id));
}

export async function decideSuggestion(
  ctx: Ctx,
  id: string,
  status: 'accepted' | 'rejected' | 'expired',
): Promise<void> {
  await ctx.db
    .update(suggestions)
    .set({ status, decidedAt: ctx.clock.now(), decidedBy: actorId(ctx) })
    .where(and(suggestionIs(ctx, id), eq(suggestions.status, 'open')));
}

/** Marks every open suggestion of a bank line as expired (it was allocated another way). */
export async function expireSuggestionsOf(ctx: Ctx, transactionId: string): Promise<number> {
  const rows = await ctx.db
    .update(suggestions)
    .set({ status: 'expired', decidedAt: ctx.clock.now(), decidedBy: actorId(ctx) })
    .where(
      and(
        eq(suggestions.workspaceId, ctx.workspaceId),
        eq(suggestions.subjectType, 'transaction'),
        eq(suggestions.subjectId, transactionId),
        eq(suggestions.status, 'open'),
      ),
    )
    .returning({ id: suggestions.id });
  return rows.length;
}

// ── year locks ──────────────────────────────────────────────────────────────────────────────

export async function isYearLocked(ctx: Ctx, year: number): Promise<boolean> {
  const [row] = await ctx.db
    .select({ year: periodLocks.taxYear })
    .from(periodLocks)
    .where(and(eq(periodLocks.workspaceId, ctx.workspaceId), eq(periodLocks.taxYear, year)))
    .limit(1);
  return row !== undefined;
}

/** Locks the year once; a second call changes nothing. Waits for running allocations of the year. */
export async function insertYearLock(ctx: Ctx, year: number): Promise<boolean> {
  const rows = await ctx.db
    .insert(periodLocks)
    .values({ workspaceId: ctx.workspaceId, taxYear: year, lockedBy: actorId(ctx) })
    .onConflictDoNothing()
    .returning({ year: periodLocks.taxYear });
  return rows.length > 0;
}

export function listYearLocks(ctx: Ctx): Promise<(typeof periodLocks.$inferSelect)[]> {
  return ctx.db
    .select()
    .from(periodLocks)
    .where(eq(periodLocks.workspaceId, ctx.workspaceId))
    .orderBy(asc(periodLocks.taxYear));
}
