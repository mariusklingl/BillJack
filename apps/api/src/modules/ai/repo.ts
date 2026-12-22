// The only place with database access of the AI module. Every query filters by the workspace of
// the context; row-level security is the second line, the guards of the migration `ai_guards`
// the third (a call is never changed, a decided suggestion never again).
import type {
  AiCallPurpose,
  AiCallStatus,
  AiCapability,
  AiFailureKind,
  AiModel,
  AiProviderName,
  AiSubjectType,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, desc, eq, gte, ne, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { aiCalls, aiSettings, aiSuggestions } = schema;

export type SettingsRow = typeof aiSettings.$inferSelect;
export type SettingsValues = Omit<
  typeof aiSettings.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt'
>;
export type CallRow = typeof aiCalls.$inferSelect;
export type SuggestionRow = typeof aiSuggestions.$inferSelect;

export const actorId = (ctx: Ctx): string | null =>
  ctx.actor.kind === 'job' ? null : ctx.actor.userId;

const settingsOfWorkspace = (ctx: Ctx): SQL | undefined =>
  eq(aiSettings.workspaceId, ctx.workspaceId);

// ── settings ─────────────────────────────────────────────────────────────────────────────────

/** The settings of the workspace; with `lock`, held `FOR UPDATE`. `null` before the first save. */
export async function findSettings(
  ctx: Ctx,
  options: { lock?: boolean } = {},
): Promise<SettingsRow | null> {
  const query = ctx.db.select().from(aiSettings).where(settingsOfWorkspace(ctx)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/**
 * The settings row, created with the given values when there is none yet; held `FOR UPDATE`.
 * Two first saves at once: the unique index decides, the loser reads the winner's row.
 */
export async function lockOrCreateSettings(
  ctx: Ctx,
  initial: SettingsValues,
): Promise<{ row: SettingsRow; created: boolean }> {
  const existing = await findSettings(ctx, { lock: true });
  if (existing) return { row: existing, created: false };
  const [inserted] = await ctx.db
    .insert(aiSettings)
    .values({ ...initial, workspaceId: ctx.workspaceId })
    .onConflictDoNothing()
    .returning();
  if (inserted) return { row: inserted, created: true };
  const raced = await findSettings(ctx, { lock: true });
  if (!raced) throw new Error('AI settings vanished during save');
  return { row: raced, created: false };
}

export async function updateSettings(
  ctx: Ctx,
  id: string,
  values: Partial<SettingsValues>,
): Promise<SettingsRow> {
  const [row] = await ctx.db
    .update(aiSettings)
    .set(values)
    .where(and(settingsOfWorkspace(ctx), eq(aiSettings.id, id)))
    .returning();
  if (!row) throw new Error('AI settings vanished during update');
  return row;
}

// ── calls ────────────────────────────────────────────────────────────────────────────────────

/**
 * Serializes the calls of one workspace until the end of the transaction, so two calls at once
 * cannot both pass the monthly limit.
 */
export async function lockCalls(ctx: Ctx): Promise<void> {
  await ctx.db.execute(
    sql`select pg_advisory_xact_lock(hashtext(${`ai_calls:${ctx.workspaceId}`}))`,
  );
}

/** The calendar month of `today` (`YYYY-MM`). */
export const monthOf = (today: string): string => today.slice(0, 7);

/**
 * Calls of the calendar month of `today` in Europe/Berlin – connection tests do not count.
 * Read-only.
 */
export async function countCallsThisMonth(
  ctx: Ctx,
  today: string,
  options: { inboxAutomaticOnly?: boolean } = {},
): Promise<number> {
  const start = sql`(date_trunc('month', ${today}::date)::timestamp at time zone 'Europe/Berlin')`;
  const [row] = await ctx.db
    .select({ calls: sql<number>`count(*)::int` })
    .from(aiCalls)
    .where(
      and(
        eq(aiCalls.workspaceId, ctx.workspaceId),
        ne(aiCalls.purpose, 'connection_test'),
        gte(aiCalls.occurredAt, start),
        options.inboxAutomaticOnly ? eq(aiCalls.inboxAutomatic, true) : undefined,
      ),
    );
  return row?.calls ?? 0;
}

export interface CallRecord {
  readonly purpose: AiCallPurpose;
  readonly provider: AiProviderName;
  readonly model: AiModel;
  readonly subject: { readonly type: AiSubjectType; readonly id: string } | null;
  readonly status: AiCallStatus;
  readonly failureKind: AiFailureKind | null;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly durationMs: number;
  readonly occurredAt: Date;
  /** An automatic reading of an inbox attachment (counts against the inbox's share). */
  readonly inboxAutomatic?: boolean;
}

/** Records one call – never its content. Returns the ID. */
export async function insertCall(ctx: Ctx, call: CallRecord): Promise<string> {
  const [row] = await ctx.db
    .insert(aiCalls)
    .values({
      workspaceId: ctx.workspaceId,
      purpose: call.purpose,
      provider: call.provider,
      model: call.model,
      subjectType: call.subject?.type ?? null,
      subjectId: call.subject?.id ?? null,
      status: call.status,
      failureKind: call.failureKind,
      inputTokens: call.inputTokens,
      outputTokens: call.outputTokens,
      durationMs: call.durationMs,
      occurredAt: call.occurredAt,
      createdBy: actorId(ctx),
      inboxAutomatic: call.inboxAutomatic ?? false,
    })
    .returning({ id: aiCalls.id });
  if (!row) throw new Error('AI call was not recorded');
  return row.id;
}

/** The latest call of a capability for a subject. */
export async function lastCallFor(
  ctx: Ctx,
  purpose: AiCallPurpose,
  subject: { readonly type: AiSubjectType; readonly id: string },
): Promise<CallRow | null> {
  const [row] = await ctx.db
    .select()
    .from(aiCalls)
    .where(
      and(
        eq(aiCalls.workspaceId, ctx.workspaceId),
        eq(aiCalls.purpose, purpose),
        eq(aiCalls.subjectType, subject.type),
        eq(aiCalls.subjectId, subject.id),
      ),
    )
    .orderBy(desc(aiCalls.occurredAt), desc(aiCalls.id))
    .limit(1);
  return row ?? null;
}

// ── suggestions ──────────────────────────────────────────────────────────────────────────────

export interface SuggestionInsert {
  readonly capability: AiCapability;
  readonly source: string;
  readonly callId: string;
  readonly subject: { readonly type: AiSubjectType; readonly id: string } | null;
  readonly proposal: unknown;
  readonly fieldConfidence: Record<string, string>;
  readonly confidence: 'certain' | 'likely';
  readonly reason: string | null;
}

export async function insertSuggestion(ctx: Ctx, values: SuggestionInsert): Promise<SuggestionRow> {
  const [row] = await ctx.db
    .insert(aiSuggestions)
    .values({
      workspaceId: ctx.workspaceId,
      capability: values.capability,
      source: values.source,
      callId: values.callId,
      subjectType: values.subject?.type ?? null,
      subjectId: values.subject?.id ?? null,
      proposal: values.proposal,
      fieldConfidence: values.fieldConfidence,
      confidence: values.confidence,
      reason: values.reason,
    })
    .returning();
  if (!row) throw new Error('AI suggestion was not stored');
  return row;
}

/** With `lock`, held `FOR UPDATE`. */
export async function findSuggestion(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<SuggestionRow | null> {
  const query = ctx.db
    .select()
    .from(aiSuggestions)
    .where(and(eq(aiSuggestions.workspaceId, ctx.workspaceId), eq(aiSuggestions.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** The open suggestion of a capability for a subject, held `FOR UPDATE`. */
export async function findOpenSuggestion(
  ctx: Ctx,
  capability: AiCapability,
  subject: { readonly type: AiSubjectType; readonly id: string },
): Promise<SuggestionRow | null> {
  const [row] = await ctx.db
    .select()
    .from(aiSuggestions)
    .where(
      and(
        eq(aiSuggestions.workspaceId, ctx.workspaceId),
        eq(aiSuggestions.capability, capability),
        eq(aiSuggestions.subjectType, subject.type),
        eq(aiSuggestions.subjectId, subject.id),
        eq(aiSuggestions.status, 'open'),
      ),
    )
    .limit(1)
    .for('update');
  return row ?? null;
}

/** The open suggestion, else the latest decided one, of a capability for a subject. */
export async function currentSuggestionFor(
  ctx: Ctx,
  capability: AiCapability,
  subject: { readonly type: AiSubjectType; readonly id: string },
): Promise<SuggestionRow | null> {
  const [row] = await ctx.db
    .select()
    .from(aiSuggestions)
    .where(
      and(
        eq(aiSuggestions.workspaceId, ctx.workspaceId),
        eq(aiSuggestions.capability, capability),
        eq(aiSuggestions.subjectType, subject.type),
        eq(aiSuggestions.subjectId, subject.id),
        ne(aiSuggestions.status, 'superseded'),
      ),
    )
    .orderBy(
      sql`case when ${aiSuggestions.status} = 'open' then 0 else 1 end`,
      desc(aiSuggestions.createdAt),
      desc(aiSuggestions.id),
    )
    .limit(1);
  return row ?? null;
}

/** Records the decision; only an open suggestion changes (the guard enforces it as well). */
export async function decideSuggestion(
  ctx: Ctx,
  id: string,
  status: 'accepted' | 'rejected' | 'superseded',
): Promise<SuggestionRow> {
  const [row] = await ctx.db
    .update(aiSuggestions)
    .set({
      status,
      decidedAt: ctx.clock.now(),
      decidedBy: status === 'superseded' ? null : actorId(ctx),
    })
    .where(
      and(
        eq(aiSuggestions.workspaceId, ctx.workspaceId),
        eq(aiSuggestions.id, id),
        eq(aiSuggestions.status, 'open'),
      ),
    )
    .returning();
  if (!row) throw new Error('AI suggestion was not open');
  return row;
}
