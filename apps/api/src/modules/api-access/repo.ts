// The only place with database access of the api-access module. Every query filters by the
// workspace of the context; row-level security is the second line, the guards of
// `…_api_access_guards` the third (a token never changes except "last used" and its revocation;
// a finished delivery never changes; nothing is deleted).
import type { WebhookFailureKind, WebhookPauseReason } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, count, desc, eq, gt, isNull, lt, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { apiTokens, users, webhookDeliveries, webhooks } = schema;

export type TokenRow = typeof apiTokens.$inferSelect;
export type TokenWithOwner = TokenRow & { readonly ownerName: string };
export type WebhookRow = typeof webhooks.$inferSelect;
export type DeliveryRow = typeof webhookDeliveries.$inferSelect;

// ── tokens ───────────────────────────────────────────────────────────────────────────────────

const tokenColumns = {
  id: apiTokens.id,
  workspaceId: apiTokens.workspaceId,
  userId: apiTokens.userId,
  name: apiTokens.name,
  tokenPrefix: apiTokens.tokenPrefix,
  tokenHash: apiTokens.tokenHash,
  scopes: apiTokens.scopes,
  expiresAt: apiTokens.expiresAt,
  lastUsedAt: apiTokens.lastUsedAt,
  revokedAt: apiTokens.revokedAt,
  revokedBy: apiTokens.revokedBy,
  createdAt: apiTokens.createdAt,
  updatedAt: apiTokens.updatedAt,
  ownerName: users.name,
};

/** Tokens of the workspace, newest first; with `userId` only that user's. */
export async function listTokens(
  ctx: Ctx,
  filter: { readonly userId?: string },
): Promise<TokenWithOwner[]> {
  const conditions: SQL[] = [eq(apiTokens.workspaceId, ctx.workspaceId)];
  if (filter.userId !== undefined) conditions.push(eq(apiTokens.userId, filter.userId));
  return ctx.db
    .select(tokenColumns)
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(...conditions))
    .orderBy(desc(apiTokens.createdAt), desc(apiTokens.id))
    .limit(500);
}

export async function findToken(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<TokenWithOwner | null> {
  const query = ctx.db
    .select(tokenColumns)
    .from(apiTokens)
    .innerJoin(users, eq(users.id, apiTokens.userId))
    .where(and(eq(apiTokens.workspaceId, ctx.workspaceId), eq(apiTokens.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update', { of: apiTokens }) : await query;
  return row ?? null;
}

/** Active tokens of a user: not revoked, not expired. */
export async function countActiveTokens(ctx: Ctx, userId: string, now: Date): Promise<number> {
  const [row] = await ctx.db
    .select({ value: count() })
    .from(apiTokens)
    .where(
      and(
        eq(apiTokens.workspaceId, ctx.workspaceId),
        eq(apiTokens.userId, userId),
        isNull(apiTokens.revokedAt),
        gt(apiTokens.expiresAt, now),
      ),
    );
  return row?.value ?? 0;
}

export async function insertToken(
  ctx: Ctx,
  values: Omit<typeof apiTokens.$inferInsert, 'workspaceId' | 'updatedAt'>,
): Promise<void> {
  await ctx.db.insert(apiTokens).values({ ...values, workspaceId: ctx.workspaceId });
}

export async function revokeToken(ctx: Ctx, id: string, by: string, at: Date): Promise<void> {
  await ctx.db
    .update(apiTokens)
    .set({ revokedAt: at, revokedBy: by })
    .where(and(eq(apiTokens.workspaceId, ctx.workspaceId), eq(apiTokens.id, id)));
}

/** Serialises the token creation of one user: the limit counts what is already there. */
export async function lockUserTokens(ctx: Ctx, userId: string): Promise<void> {
  await ctx.db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`api_tokens:${ctx.workspaceId}:${userId}`}, 0))`,
  );
}

// ── webhooks ─────────────────────────────────────────────────────────────────────────────────

const webhookIs = (ctx: Ctx, id: string): SQL | undefined =>
  and(eq(webhooks.workspaceId, ctx.workspaceId), eq(webhooks.id, id), isNull(webhooks.deletedAt));

export async function listWebhooks(ctx: Ctx): Promise<WebhookRow[]> {
  return ctx.db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.workspaceId, ctx.workspaceId), isNull(webhooks.deletedAt)))
    .orderBy(asc(webhooks.createdAt), asc(webhooks.id));
}

/** A webhook that is not deleted; with `lock`, held `FOR UPDATE`. */
export async function findWebhook(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<WebhookRow | null> {
  const query = ctx.db.select().from(webhooks).where(webhookIs(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Any webhook of the workspace, deleted ones included (deliveries keep pointing at them). */
export async function findWebhookForDelivery(ctx: Ctx, id: string): Promise<WebhookRow | null> {
  const [row] = await ctx.db
    .select()
    .from(webhooks)
    .where(and(eq(webhooks.workspaceId, ctx.workspaceId), eq(webhooks.id, id)))
    .limit(1)
    .for('update');
  return row ?? null;
}

export async function countWebhooks(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ value: count() })
    .from(webhooks)
    .where(and(eq(webhooks.workspaceId, ctx.workspaceId), isNull(webhooks.deletedAt)));
  return row?.value ?? 0;
}

/** Serialises webhook creation in a workspace: the limit counts what is already there. */
export async function lockWebhooks(ctx: Ctx): Promise<void> {
  await ctx.db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`webhooks:${ctx.workspaceId}`}, 0))`,
  );
}

/** Active webhooks that subscribed to an event type. */
export async function listSubscribers(ctx: Ctx, eventType: string): Promise<WebhookRow[]> {
  return ctx.db
    .select()
    .from(webhooks)
    .where(
      and(
        eq(webhooks.workspaceId, ctx.workspaceId),
        isNull(webhooks.deletedAt),
        eq(webhooks.status, 'active'),
        sql`${eventType} = any(${webhooks.events})`,
      ),
    )
    .orderBy(asc(webhooks.id));
}

export async function insertWebhook(
  ctx: Ctx,
  values: Omit<typeof webhooks.$inferInsert, 'workspaceId' | 'updatedAt'>,
): Promise<void> {
  await ctx.db.insert(webhooks).values({ ...values, workspaceId: ctx.workspaceId });
}

export type WebhookChange = Partial<
  Pick<
    typeof webhooks.$inferInsert,
    | 'url'
    | 'description'
    | 'events'
    | 'secretEnc'
    | 'secretKeyVersion'
    | 'status'
    | 'pausedAt'
    | 'pausedReason'
    | 'consecutiveFailures'
    | 'lastDeliveryAt'
    | 'lastSuccessAt'
    | 'deletedAt'
  >
>;

export async function updateWebhook(ctx: Ctx, id: string, change: WebhookChange): Promise<void> {
  await ctx.db
    .update(webhooks)
    .set(change)
    .where(and(eq(webhooks.workspaceId, ctx.workspaceId), eq(webhooks.id, id)));
}

export function pauseChange(reason: WebhookPauseReason, at: Date): WebhookChange {
  return { status: 'paused', pausedAt: at, pausedReason: reason };
}

// ── deliveries ───────────────────────────────────────────────────────────────────────────────

/** Inserts a delivery; `null` when this event was already planned for this webhook. */
export async function insertDelivery(
  ctx: Ctx,
  values: Pick<
    typeof webhookDeliveries.$inferInsert,
    'id' | 'webhookId' | 'eventId' | 'eventType' | 'body' | 'createdAt'
  >,
): Promise<string | null> {
  const rows = await ctx.db
    .insert(webhookDeliveries)
    .values({ ...values, workspaceId: ctx.workspaceId })
    .onConflictDoNothing()
    .returning({ id: webhookDeliveries.id });
  return rows[0]?.id ?? null;
}

export async function findDelivery(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<DeliveryRow | null> {
  const query = ctx.db
    .select()
    .from(webhookDeliveries)
    .where(and(eq(webhookDeliveries.workspaceId, ctx.workspaceId), eq(webhookDeliveries.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** Deliveries of a webhook, newest first (IDs are UUIDv7: their order is the creation order). */
export async function listDeliveries(
  ctx: Ctx,
  webhookId: string,
  page: { readonly limit: number; readonly before?: string },
): Promise<DeliveryRow[]> {
  const conditions: SQL[] = [
    eq(webhookDeliveries.workspaceId, ctx.workspaceId),
    eq(webhookDeliveries.webhookId, webhookId),
  ];
  if (page.before !== undefined) conditions.push(lt(webhookDeliveries.id, page.before));
  return ctx.db
    .select()
    .from(webhookDeliveries)
    .where(and(...conditions))
    .orderBy(desc(webhookDeliveries.id))
    .limit(page.limit + 1);
}

export interface AttemptResult {
  readonly status: 'pending' | 'succeeded' | 'failed';
  readonly attempts: number;
  readonly responseStatus: number | null;
  readonly failureKind: WebhookFailureKind | null;
  readonly nextAttemptAt: Date | null;
  readonly lastAttemptAt: Date | null;
  readonly deliveredAt: Date | null;
}

export async function recordAttempt(ctx: Ctx, id: string, result: AttemptResult): Promise<void> {
  await ctx.db
    .update(webhookDeliveries)
    .set(result)
    .where(and(eq(webhookDeliveries.workspaceId, ctx.workspaceId), eq(webhookDeliveries.id, id)));
}
