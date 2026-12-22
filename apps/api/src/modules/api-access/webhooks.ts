// Webhooks of a workspace (PLT-11): a target URL and the events it receives. Only owners manage
// them (they send data out of the workspace). The signing secret appears once – when the webhook
// is created or its secret rotated – and is kept sealed by the kernel's keyring. A target is
// checked when it is saved and again before every attempt (outbound.ts).
import {
  apiAccessEvents,
  MAX_WEBHOOKS_PER_WORKSPACE,
  WEBHOOK_PING_EVENT,
  webhookDeliverySchema,
  webhookSchema,
  type Webhook,
  type WebhookDelivery,
  type WebhookDeliveryListResponse,
  type WebhookEventType,
  type WebhookListResponse,
  type WebhookPayload,
  type WebhookWithSecretResponse,
} from '@billjack/contracts';
import { idSchema } from '@billjack/contracts';
import { uuidv7 } from '@billjack/db';
import { forbidden, notFound, secrets, type Ctx } from '../../kernel/index.ts';
import type { ApiAccessDeps } from './deps.ts';
import { apiAccessError, invalidCursor, targetRejected } from './errors.ts';
import { deliverWebhookJobRef } from './job-ref.ts';
import { checkTarget } from './outbound.ts';
import * as repo from './repo.ts';
import { newWebhookSecret, WEBHOOK_SECRET_PURPOSE } from './signature.ts';

function userOf(ctx: Ctx): string {
  if (ctx.actor.kind !== 'user') throw forbidden();
  return ctx.actor.userId;
}

const iso = (value: Date | null): string | null => value?.toISOString() ?? null;

export function toWebhook(row: repo.WebhookRow): Webhook {
  return webhookSchema.parse({
    id: row.id,
    url: row.url,
    description: row.description,
    events: row.events,
    status: row.status,
    pausedReason: row.pausedReason,
    pausedAt: iso(row.pausedAt),
    consecutiveFailures: row.consecutiveFailures,
    lastDeliveryAt: iso(row.lastDeliveryAt),
    lastSuccessAt: iso(row.lastSuccessAt),
    createdAt: row.createdAt.toISOString(),
  });
}

export function toDelivery(row: repo.DeliveryRow): WebhookDelivery {
  return webhookDeliverySchema.parse({
    id: row.id,
    webhookId: row.webhookId,
    eventId: row.eventId,
    eventType: row.eventType,
    status: row.status,
    attempts: row.attempts,
    responseStatus: row.responseStatus,
    failureKind: row.failureKind,
    nextAttemptAt: iso(row.nextAttemptAt),
    lastAttemptAt: iso(row.lastAttemptAt),
    deliveredAt: iso(row.deliveredAt),
    createdAt: row.createdAt.toISOString(),
  });
}

async function requireWebhook(ctx: Ctx, id: string, lock = false): Promise<repo.WebhookRow> {
  const row = await repo.findWebhook(ctx, id, { lock });
  if (!row) throw notFound('Webhook');
  return row;
}

async function assertTarget(deps: ApiAccessDeps, url: string): Promise<void> {
  const check = await checkTarget(url, deps.policy, deps.lookup);
  if (!check.ok) throw targetRejected({ reason: check.reason });
}

/** Host of a URL for the protocol – never the path or query, which may carry a key. */
const hostOf = (url: string): string => new URL(url).host;

export async function listWebhooks(ctx: Ctx): Promise<WebhookListResponse> {
  return { items: (await repo.listWebhooks(ctx)).map(toWebhook) };
}

export interface WebhookInput {
  readonly url: string;
  readonly description: string | null;
  readonly events: readonly WebhookEventType[];
}

export async function createWebhook(
  ctx: Ctx,
  deps: ApiAccessDeps,
  input: WebhookInput,
): Promise<WebhookWithSecretResponse> {
  const userId = userOf(ctx);
  await assertTarget(deps, input.url);
  await repo.lockWebhooks(ctx);
  if ((await repo.countWebhooks(ctx)) >= MAX_WEBHOOKS_PER_WORKSPACE) {
    throw apiAccessError(
      409,
      'WEBHOOK_LIMIT_REACHED',
      `At most ${String(MAX_WEBHOOKS_PER_WORKSPACE)} webhooks per workspace`,
    );
  }
  const secret = newWebhookSecret();
  const sealed = await secrets.seal(ctx, WEBHOOK_SECRET_PURPOSE, secret);
  const now = ctx.clock.now();
  const id = uuidv7(now.getTime());
  const events = [...new Set(input.events)];
  await repo.insertWebhook(ctx, {
    id,
    url: input.url,
    description: input.description,
    events,
    secretEnc: sealed.ciphertext,
    secretKeyVersion: sealed.keyVersion,
    createdBy: userId,
    createdAt: now,
  });
  await ctx.emit(
    apiAccessEvents.WebhookCreated,
    { webhookId: id, events },
    { entity: { type: 'webhook', id }, summary: `Webhook an ${hostOf(input.url)} angelegt` },
  );
  return { webhook: toWebhook(await requireWebhook(ctx, id)), secret };
}

export interface WebhookChangeInput {
  readonly url?: string | undefined;
  readonly description?: string | null | undefined;
  readonly events?: readonly WebhookEventType[] | undefined;
}

export async function updateWebhook(
  ctx: Ctx,
  deps: ApiAccessDeps,
  id: string,
  input: WebhookChangeInput,
): Promise<Webhook> {
  const row = await requireWebhook(ctx, id, true);
  const change: repo.WebhookChange = {};
  const fields: ('url' | 'description' | 'events')[] = [];
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  if (input.url !== undefined && input.url !== row.url) {
    await assertTarget(deps, input.url);
    change.url = input.url;
    fields.push('url');
    diff['url'] = { from: hostOf(row.url), to: hostOf(input.url) };
  }
  if (input.description !== undefined && input.description !== row.description) {
    change.description = input.description;
    fields.push('description');
    diff['description'] = { from: row.description, to: input.description };
  }
  if (input.events !== undefined) {
    const events = [...new Set(input.events)];
    if (events.join(',') !== row.events.join(',')) {
      change.events = events;
      fields.push('events');
      diff['events'] = { from: row.events, to: events };
    }
  }
  if (fields.length === 0) return toWebhook(row);
  await repo.updateWebhook(ctx, id, change);
  await ctx.emit(
    apiAccessEvents.WebhookUpdated,
    { webhookId: id, fields },
    { entity: { type: 'webhook', id }, summary: 'Webhook geändert', diff },
  );
  return toWebhook(await requireWebhook(ctx, id));
}

export async function rotateSecret(ctx: Ctx, id: string): Promise<WebhookWithSecretResponse> {
  await requireWebhook(ctx, id, true);
  const secret = newWebhookSecret();
  const sealed = await secrets.seal(ctx, WEBHOOK_SECRET_PURPOSE, secret);
  await repo.updateWebhook(ctx, id, {
    secretEnc: sealed.ciphertext,
    secretKeyVersion: sealed.keyVersion,
  });
  await ctx.emit(
    apiAccessEvents.WebhookSecretRotated,
    { webhookId: id },
    { entity: { type: 'webhook', id }, summary: 'Signatur-Geheimnis des Webhooks erneuert' },
  );
  return { webhook: toWebhook(await requireWebhook(ctx, id)), secret };
}

export async function pauseWebhook(ctx: Ctx, id: string): Promise<Webhook> {
  const row = await requireWebhook(ctx, id, true);
  if (row.status === 'paused') return toWebhook(row);
  await repo.updateWebhook(ctx, id, repo.pauseChange('manual', ctx.clock.now()));
  await ctx.emit(
    apiAccessEvents.WebhookPaused,
    { webhookId: id, reason: 'manual' },
    { entity: { type: 'webhook', id }, summary: 'Webhook pausiert' },
  );
  return toWebhook(await requireWebhook(ctx, id));
}

/** Starts sending again; the count of failures starts from zero. */
export async function resumeWebhook(ctx: Ctx, id: string): Promise<Webhook> {
  const row = await requireWebhook(ctx, id, true);
  if (row.status === 'active') return toWebhook(row);
  await repo.updateWebhook(ctx, id, {
    status: 'active',
    pausedAt: null,
    pausedReason: null,
    consecutiveFailures: 0,
  });
  await ctx.emit(
    apiAccessEvents.WebhookResumed,
    { webhookId: id },
    { entity: { type: 'webhook', id }, summary: 'Webhook fortgesetzt' },
  );
  return toWebhook(await requireWebhook(ctx, id));
}

/** Marks the webhook deleted: it receives nothing more; its delivery protocol stays. */
export async function deleteWebhook(ctx: Ctx, id: string): Promise<void> {
  const row = await requireWebhook(ctx, id, true);
  await repo.updateWebhook(ctx, id, { deletedAt: ctx.clock.now() });
  await ctx.emit(
    apiAccessEvents.WebhookDeleted,
    { webhookId: id },
    { entity: { type: 'webhook', id }, summary: `Webhook an ${hostOf(row.url)} gelöscht` },
  );
}

/** Queues a `webhook.ping` – also for a paused webhook, to check the receiver before resuming. */
export async function testWebhook(ctx: Ctx, id: string): Promise<WebhookDelivery> {
  await requireWebhook(ctx, id);
  const now = ctx.clock.now();
  const deliveryId = uuidv7(now.getTime());
  const body: WebhookPayload = {
    id: deliveryId,
    type: WEBHOOK_PING_EVENT,
    version: 1,
    occurredAt: now.toISOString(),
    entity: null,
    data: { webhookId: id },
  };
  await repo.insertDelivery(ctx, {
    id: deliveryId,
    webhookId: id,
    eventId: null,
    eventType: WEBHOOK_PING_EVENT,
    body,
    createdAt: now,
  });
  await ctx.enqueue(deliverWebhookJobRef, { deliveryId });
  const row = await repo.findDelivery(ctx, deliveryId);
  if (!row) throw notFound('Webhook delivery');
  return toDelivery(row);
}

export async function listDeliveries(
  ctx: Ctx,
  id: string,
  page: { readonly limit: number; readonly cursor?: string | undefined },
): Promise<WebhookDeliveryListResponse> {
  await requireWebhook(ctx, id);
  let before: string | undefined;
  if (page.cursor !== undefined) {
    const parsed = idSchema.safeParse(page.cursor);
    if (!parsed.success) throw invalidCursor();
    before = parsed.data;
  }
  const rows = await repo.listDeliveries(ctx, id, {
    limit: page.limit,
    ...(before === undefined ? {} : { before }),
  });
  const items = rows.slice(0, page.limit);
  const last = items.at(-1);
  return {
    items: items.map(toDelivery),
    ...(rows.length > page.limit && last ? { nextCursor: last.id } : {}),
  };
}
