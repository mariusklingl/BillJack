// Delivering one webhook delivery (the job `api_access.deliver_webhook`). The delivery and its
// webhook are locked for the attempt, so two workers never send it twice; a delivery that is no
// longer pending is left alone. Every attempt checks the target again (a host may resolve
// elsewhere tomorrow), signs the stored body with the current secret and sends it once. Failed
// attempts are retried with growing pauses, at most `MAX_WEBHOOK_ATTEMPTS` times; after
// `WEBHOOK_MAX_CONSECUTIVE_FAILURES` failed attempts in a row the webhook is paused.
//
// The attempt runs inside the job's transaction (like the mail delivery). If the commit after a
// successful attempt failed, the receiver would get the same delivery again – with the same
// `X-BillJack-Delivery`, so it can recognise the repetition.
import {
  apiAccessEvents,
  MAX_WEBHOOK_ATTEMPTS,
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_EVENT_HEADER,
  WEBHOOK_MAX_CONSECUTIVE_FAILURES,
  WEBHOOK_PING_EVENT,
  WEBHOOK_SIGNATURE_HEADER,
  type WebhookFailureKind,
} from '@billjack/contracts';
import { secrets, type Ctx, type WorkspaceJob } from '../../kernel/index.ts';
import type { ApiAccessDeps } from './deps.ts';
import { deliverWebhookJobRef, type DeliverWebhookJobData } from './job-ref.ts';
import { checkTarget } from './outbound.ts';
import * as repo from './repo.ts';
import { signatureHeader, WEBHOOK_SECRET_PURPOSE } from './signature.ts';

/** Pause before attempt 2, 3, …, 6 (in minutes). */
export const RETRY_DELAYS_MINUTES = [1, 5, 30, 120, 360] as const;

const MINUTE_MS = 60_000;

type Outcome =
  | { readonly ok: true; readonly status: number }
  | { readonly ok: false; readonly kind: WebhookFailureKind; readonly status: number | null };

async function attempt(
  ctx: Ctx,
  deps: ApiAccessDeps,
  webhook: repo.WebhookRow,
  delivery: repo.DeliveryRow,
): Promise<Outcome> {
  const check = await checkTarget(webhook.url, deps.policy, deps.lookup);
  if (!check.ok) {
    return {
      ok: false,
      kind: check.reason === 'host_not_found' ? 'host_not_found' : 'target_rejected',
      status: null,
    };
  }
  const secret = await secrets.open(ctx, WEBHOOK_SECRET_PURPOSE, {
    ciphertext: webhook.secretEnc,
    keyVersion: webhook.secretKeyVersion,
  });
  const body = JSON.stringify(delivery.body);
  const timestamp = Math.floor(ctx.clock.now().getTime() / 1000);
  return deps.send(check.target, {
    body,
    headers: {
      [WEBHOOK_SIGNATURE_HEADER]: signatureHeader(secret, timestamp, body),
      [WEBHOOK_EVENT_HEADER]: delivery.eventType,
      [WEBHOOK_DELIVERY_HEADER]: delivery.id,
    },
  });
}

/** One attempt for a pending delivery; returns what became of it (for tests). */
export async function deliverWebhook(
  ctx: Ctx,
  deps: ApiAccessDeps,
  deliveryId: string,
): Promise<repo.DeliveryRow['status'] | 'skipped'> {
  const delivery = await repo.findDelivery(ctx, deliveryId, { lock: true });
  if (!delivery || delivery.status !== 'pending') return 'skipped';
  const webhook = await repo.findWebhookForDelivery(ctx, delivery.webhookId);
  const now = ctx.clock.now();

  // Deleted or paused: nothing is sent. A test delivery still goes to a paused webhook – that is
  // how the receiver is checked before the webhook is resumed.
  const ping = delivery.eventType === WEBHOOK_PING_EVENT;
  if (!webhook || webhook.deletedAt !== null || (webhook.status === 'paused' && !ping)) {
    await repo.recordAttempt(ctx, delivery.id, {
      status: 'failed',
      attempts: delivery.attempts,
      responseStatus: null,
      failureKind: 'webhook_paused',
      nextAttemptAt: null,
      lastAttemptAt: delivery.lastAttemptAt,
      deliveredAt: null,
    });
    return 'failed';
  }

  const outcome = await attempt(ctx, deps, webhook, delivery);
  const attempts = delivery.attempts + 1;

  if (outcome.ok) {
    await repo.recordAttempt(ctx, delivery.id, {
      status: 'succeeded',
      attempts,
      responseStatus: outcome.status,
      failureKind: null,
      nextAttemptAt: null,
      lastAttemptAt: now,
      deliveredAt: now,
    });
    await repo.updateWebhook(ctx, webhook.id, {
      consecutiveFailures: 0,
      lastDeliveryAt: now,
      lastSuccessAt: now,
    });
    return 'succeeded';
  }

  const failures = webhook.consecutiveFailures + 1;
  const pause = webhook.status === 'active' && failures >= WEBHOOK_MAX_CONSECUTIVE_FAILURES;
  const delay = RETRY_DELAYS_MINUTES[attempts - 1];
  const retry = !pause && !ping && attempts < MAX_WEBHOOK_ATTEMPTS && delay !== undefined;
  const nextAttemptAt = retry ? new Date(now.getTime() + delay * MINUTE_MS) : null;

  await repo.recordAttempt(ctx, delivery.id, {
    status: retry ? 'pending' : 'failed',
    attempts,
    responseStatus: outcome.status,
    failureKind: outcome.kind,
    nextAttemptAt,
    lastAttemptAt: now,
    deliveredAt: null,
  });
  await repo.updateWebhook(ctx, webhook.id, {
    consecutiveFailures: failures,
    lastDeliveryAt: now,
    ...(pause ? repo.pauseChange('failures', now) : {}),
  });
  if (pause) {
    await ctx.emit(
      apiAccessEvents.WebhookPaused,
      { webhookId: webhook.id, reason: 'failures' },
      {
        entity: { type: 'webhook', id: webhook.id },
        summary: `Webhook nach ${String(failures)} Fehlversuchen in Folge pausiert`,
      },
    );
  }
  if (nextAttemptAt) {
    await ctx.enqueue(
      deliverWebhookJobRef,
      { deliveryId: delivery.id },
      { startAfter: nextAttemptAt, singletonKey: `${delivery.id}:${String(attempts + 1)}` },
    );
  }
  return retry ? 'pending' : 'failed';
}

export function createDeliverWebhookJob(deps: ApiAccessDeps): WorkspaceJob<DeliverWebhookJobData> {
  return {
    ...deliverWebhookJobRef,
    handle: async (ctx, data) => {
      await deliverWebhook(ctx, deps, data.deliveryId);
    },
  };
}
