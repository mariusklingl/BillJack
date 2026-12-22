// The only place with the queries of the digest module. Every query filters by the workspace of
// the context; the row-level security of the database is the second line.
import type { DigestFailure, DigestRunStatus, DigestSettingsInput } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, desc, eq } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

export type SettingRow = typeof schema.digestSettings.$inferSelect;
export type RunRow = typeof schema.digestRuns.$inferSelect;

const settings = schema.digestSettings;
const runs = schema.digestRuns;

const ofPerson = (ctx: Ctx, userId: string) =>
  and(eq(settings.workspaceId, ctx.workspaceId), eq(settings.userId, userId));

export async function findSetting(ctx: Ctx, userId: string): Promise<SettingRow | undefined> {
  const [row] = await ctx.db.select().from(settings).where(ofPerson(ctx, userId)).limit(1);
  return row;
}

/** The setting with a row lock: sending and probing of one person never run side by side. */
export async function lockSetting(ctx: Ctx, userId: string): Promise<SettingRow | undefined> {
  const [row] = await ctx.db
    .select()
    .from(settings)
    .where(ofPerson(ctx, userId))
    .limit(1)
    .for('update');
  return row;
}

export async function enabledSettings(ctx: Ctx): Promise<SettingRow[]> {
  return ctx.db
    .select()
    .from(settings)
    .where(and(eq(settings.workspaceId, ctx.workspaceId), eq(settings.enabled, true)))
    .orderBy(settings.userId);
}

export async function upsertSetting(
  ctx: Ctx,
  userId: string,
  input: DigestSettingsInput,
): Promise<SettingRow> {
  const [row] = await ctx.db
    .insert(settings)
    .values({ workspaceId: ctx.workspaceId, userId, ...input })
    .onConflictDoUpdate({
      target: [settings.workspaceId, settings.userId],
      set: { ...input, updatedAt: ctx.clock.now() },
    })
    .returning();
  if (!row) throw new Error('digest setting not stored');
  return row;
}

/** Stores when the probe mail was asked for (the row exists and is locked). */
export async function touchProbe(ctx: Ctx, userId: string): Promise<void> {
  await ctx.db
    .update(settings)
    .set({ lastProbeAt: ctx.clock.now(), updatedAt: ctx.clock.now() })
    .where(ofPerson(ctx, userId));
}

export async function findRun(
  ctx: Ctx,
  userId: string,
  period: string,
): Promise<RunRow | undefined> {
  const [row] = await ctx.db
    .select()
    .from(runs)
    .where(
      and(eq(runs.workspaceId, ctx.workspaceId), eq(runs.userId, userId), eq(runs.period, period)),
    )
    .limit(1);
  return row;
}

export async function latestRun(ctx: Ctx, userId: string): Promise<RunRow | undefined> {
  const [row] = await ctx.db
    .select()
    .from(runs)
    .where(and(eq(runs.workspaceId, ctx.workspaceId), eq(runs.userId, userId)))
    .orderBy(desc(runs.ranAt), desc(runs.id))
    .limit(1);
  return row;
}

export interface Outcome {
  readonly status: DigestRunStatus;
  readonly failure: DigestFailure | null;
  readonly points: number | null;
}

/** First outcome of a period: a new row. */
export async function insertRun(
  ctx: Ctx,
  userId: string,
  period: string,
  outcome: Outcome,
): Promise<RunRow> {
  const [row] = await ctx.db
    .insert(runs)
    .values({
      workspaceId: ctx.workspaceId,
      userId,
      period,
      ...outcome,
      attempts: 1,
      ranAt: ctx.clock.now(),
    })
    .returning();
  if (!row) throw new Error('digest run not stored');
  return row;
}

/** Another try of a failed run: the guard of the database counts exactly one attempt more. */
export async function retryRun(ctx: Ctx, previous: RunRow, outcome: Outcome): Promise<RunRow> {
  const [row] = await ctx.db
    .update(runs)
    .set({
      ...outcome,
      attempts: previous.attempts + 1,
      ranAt: ctx.clock.now(),
      updatedAt: ctx.clock.now(),
    })
    .where(and(eq(runs.workspaceId, ctx.workspaceId), eq(runs.id, previous.id)))
    .returning();
  if (!row) throw new Error('digest run not updated');
  return row;
}
