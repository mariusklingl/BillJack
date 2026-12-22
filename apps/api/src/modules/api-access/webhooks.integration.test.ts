// Acceptance of the webhooks: targets must be public https addresses (checked
// when saved and before every attempt, redirects never followed); every delivery is signed and a
// test receiver recomputes the signature; the secret appears once and is stored sealed; failed
// attempts are retried and 20 failures in a row pause the webhook; only owners manage webhooks;
// one workspace never sees another one's webhooks.
import {
  contactEvents,
  errorResponseSchema,
  MAX_WEBHOOK_ATTEMPTS,
  WEBHOOK_DELIVERY_HEADER,
  WEBHOOK_EVENT_HEADER,
  WEBHOOK_MAX_CONSECUTIVE_FAILURES,
  WEBHOOK_SECRET_PATTERN,
  WEBHOOK_SIGNATURE_HEADER,
  webhookDeliveryListResponseSchema,
  webhookListResponseSchema,
  webhookPayloadSchema,
  webhookSchema,
  webhookTargetErrorDetailsSchema,
  webhookTestResponseSchema,
  webhookWithSecretResponseSchema,
  type WebhookWithSecretResponse,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deliverEvent } from '../../kernel/events/dispatcher.ts';
import { HandlerIndex, fromModuleHandler } from '../../kernel/events/handlers.ts';
import { deliverWebhook } from './deliver.ts';
import { planDeliveries, webhookHandlers } from './fan-out.ts';
import { verifyWebhookSignature } from './signature.ts';
import {
  dumpTables,
  startApiAccessBed,
  startReceiver,
  type ApiAccessBed,
  type Receiver,
} from './testing.ts';

let t: ApiAccessBed;
let receiver: Receiver;
let other: Receiver;

beforeAll(async () => {
  t = await startApiAccessBed();
  receiver = await startReceiver();
  other = await startReceiver();
}, 180_000);

afterAll(async () => {
  await receiver?.close();
  await other?.close();
  await t?.close();
});

beforeEach(async () => {
  // Every test starts without webhooks in workspace A (at most ten may exist).
  const list = webhookListResponseSchema.parse(
    await (await t.call('GET', '/api-access/webhooks', { session: t.sessions.owner })).json(),
  );
  for (const hook of list.items) {
    await t.call('DELETE', `/api-access/webhooks/${hook.id}`, { session: t.sessions.owner });
  }
  t.policy.allowPrivateHosts = false;
  receiver.respond = { status: 204 };
  receiver.received.length = 0;
  other.received.length = 0;
});

const errorOf = async (response: Response) =>
  errorResponseSchema.parse(await response.json()).error;

async function createHook(
  body: Record<string, unknown>,
  session = t.sessions.owner,
): Promise<WebhookWithSecretResponse> {
  const response = await t.call('POST', '/api-access/webhooks', { session, body });
  expect(response.status, await response.clone().text()).toBe(201);
  return webhookWithSecretResponseSchema.parse(await response.json());
}

/** A webhook pointing at the receiver (private address – allowed only with the test switch). */
async function receiverHook(events: string[] = ['contact.created']) {
  t.policy.allowPrivateHosts = true;
  return createHook({ url: receiver.url, events });
}

/** Emits `contact.created` in workspace A and runs the fan-out handler like the dispatcher does. */
async function emitContactCreated(workspace = t.bed.workspaces.a): Promise<string> {
  const contactId = uuidv7();
  await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.emit(
      contactEvents.ContactCreated,
      { contactId, kind: 'organization', roles: ['customer'] },
      { entity: { type: 'contact', id: contactId }, summary: 'Kontakt Holzwerk Nord angelegt' },
    ),
  );
  const [event] = await t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db
      .select({ id: schema.outboxEvents.id })
      .from(schema.outboxEvents)
      .where(eq(schema.outboxEvents.entityId, contactId)),
  );
  if (!event) throw new Error('event missing');
  const index = new HandlerIndex(webhookHandlers().map(fromModuleHandler));
  const result = await deliverEvent(t.bed.runtime, index, {
    eventId: event.id,
    workspaceId: workspace.id,
    handler: 'api_access.webhook_contact_created',
  });
  expect(result).toBe('delivered');
  return event.id;
}

async function deliveriesOf(webhookId: string, workspace = t.bed.workspaces.a) {
  return t.bed.inWorkspace(workspace, (ctx) =>
    ctx.db
      .select()
      .from(schema.webhookDeliveries)
      .where(eq(schema.webhookDeliveries.webhookId, webhookId)),
  );
}

const deliver = (id: string) =>
  t.bed.inWorkspace(t.bed.workspaces.a, (ctx) => deliverWebhook(ctx, t.deps, id));

describe('targets (SSRF)', () => {
  it('accepts a public https target and shows the secret exactly once', async () => {
    const created = await createHook({
      url: 'https://hooks.billjack.example/eingang?quelle=billjack',
      description: 'Buchhaltung',
      events: ['invoice.finalized', 'invoice.paid'],
    });
    expect(created.secret).toMatch(WEBHOOK_SECRET_PATTERN);
    expect(created.webhook).toMatchObject({
      status: 'active',
      events: ['invoice.finalized', 'invoice.paid'],
      consecutiveFailures: 0,
    });
    const list = await t.call('GET', '/api-access/webhooks', { session: t.sessions.owner });
    expect(await list.text()).not.toContain(created.secret);
    await t.bed.settle();
    expect(await dumpTables(t)).not.toContain(created.secret.slice(6));
  });

  it('refuses http://, loopback, private, link-local, mixed and unknown hosts', async () => {
    for (const [url, reason] of [
      ['http://hooks.billjack.example/eingang', 'not_https'],
      ['https://127.0.0.1/eingang', 'private_address'],
      ['https://[::1]/eingang', 'private_address'],
      ['https://10.1.2.3/eingang', 'private_address'],
      ['https://intern.billjack.example/eingang', 'private_address'],
      ['https://gemischt.billjack.example/eingang', 'private_address'],
      ['https://metadata.billjack.example/latest', 'private_address'],
      ['https://unbekannt.billjack.example/eingang', 'host_not_found'],
    ] as const) {
      const response = await t.call('POST', '/api-access/webhooks', {
        session: t.sessions.owner,
        body: { url, events: ['invoice.paid'] },
      });
      expect({ url, status: response.status }).toEqual({ url, status: 422 });
      const error = await errorOf(response);
      expect(error.code).toBe('WEBHOOK_TARGET_REJECTED');
      expect(webhookTargetErrorDetailsSchema.parse(error.details)).toEqual({ reason });
    }
  });

  it('refuses URLs with credentials, fragments, other schemes and unknown events (400)', async () => {
    for (const body of [
      { url: 'https://nutzer:geheim@hooks.billjack.example/', events: ['invoice.paid'] },
      { url: 'https://hooks.billjack.example/#teil', events: ['invoice.paid'] },
      { url: 'ftp://hooks.billjack.example/', events: ['invoice.paid'] },
      { url: 'https://hooks.billjack.example/', events: [] },
      { url: 'https://hooks.billjack.example/', events: ['settings.company_updated'] },
      { url: 'https://hooks.billjack.example/', events: ['api_token.created'] },
    ]) {
      const response = await t.call('POST', '/api-access/webhooks', {
        session: t.sessions.owner,
        body,
      });
      expect({ body, status: response.status }).toEqual({ body, status: 400 });
    }
  });

  it('checks the target again before every attempt (DNS may change)', async () => {
    const created = await createHook({
      url: 'https://hooks.billjack.example/eingang',
      events: ['contact.created'],
    });
    const original = t.deps.lookup;
    // The host now resolves to a private address: the attempt is refused, nothing is sent.
    Object.assign(t.deps, { lookup: () => Promise.resolve(['10.0.0.9']) });
    try {
      await emitContactCreated();
      const [delivery] = await deliveriesOf(created.webhook.id);
      expect(await deliver(delivery?.id ?? '')).toBe('pending');
      const [after] = await deliveriesOf(created.webhook.id);
      expect(after).toMatchObject({
        status: 'pending',
        attempts: 1,
        failureKind: 'target_rejected',
      });
    } finally {
      Object.assign(t.deps, { lookup: original });
      await t.call('DELETE', `/api-access/webhooks/${created.webhook.id}`, {
        session: t.sessions.owner,
      });
    }
  });

  it('never follows a redirect – also not to a private address', async () => {
    const created = await receiverHook();
    receiver.respond = { status: 302, headers: { Location: other.url } };
    await emitContactCreated();
    const [delivery] = await deliveriesOf(created.webhook.id);
    expect(await deliver(delivery?.id ?? '')).toBe('pending');
    expect(receiver.received).toHaveLength(1);
    expect(other.received).toHaveLength(0);
    const [after] = await deliveriesOf(created.webhook.id);
    expect(after).toMatchObject({ failureKind: 'redirect', responseStatus: 302 });
    await t.call('DELETE', `/api-access/webhooks/${created.webhook.id}`, {
      session: t.sessions.owner,
    });
  });
});

describe('delivery', () => {
  it('sends the event signed; the receiver recomputes the signature', async () => {
    const created = await receiverHook(['contact.created', 'invoice.paid']);
    const eventId = await emitContactCreated();
    const [delivery] = await deliveriesOf(created.webhook.id);
    expect(delivery).toMatchObject({ status: 'pending', eventId, eventType: 'contact.created' });
    expect(await deliver(delivery?.id ?? '')).toBe('succeeded');

    expect(receiver.received).toHaveLength(1);
    const request = receiver.received[0];
    if (!request) throw new Error('nothing received');
    expect(request.method).toBe('POST');
    expect(request.headers['content-type']).toBe('application/json; charset=utf-8');
    expect(request.headers[WEBHOOK_EVENT_HEADER.toLowerCase()]).toBe('contact.created');
    expect(request.headers[WEBHOOK_DELIVERY_HEADER.toLowerCase()]).toBe(delivery?.id);
    const header = String(request.headers[WEBHOOK_SIGNATURE_HEADER.toLowerCase()]);
    const nowSeconds = Math.floor(t.bed.clock.now().getTime() / 1000);
    expect(
      verifyWebhookSignature({ secret: created.secret, header, body: request.body, nowSeconds }),
    ).toBe(true);
    // Recomputed by hand, like a receiver in another language would.
    const { createHmac } = await import('node:crypto');
    const [, timestamp = ''] = /t=(\d+)/.exec(header) ?? [];
    const expected = createHmac('sha256', created.secret)
      .update(`${timestamp}.${request.body}`)
      .digest('hex');
    expect(header).toBe(`t=${timestamp},v1=${expected}`);
    // A wrong secret, a changed body or an old time stamp do not verify.
    expect(
      verifyWebhookSignature({ secret: 'whsec_falsch', header, body: request.body, nowSeconds }),
    ).toBe(false);
    expect(
      verifyWebhookSignature({
        secret: created.secret,
        header,
        body: `${request.body} `,
        nowSeconds,
      }),
    ).toBe(false);
    expect(
      verifyWebhookSignature({
        secret: created.secret,
        header,
        body: request.body,
        nowSeconds: nowSeconds + 3_600,
      }),
    ).toBe(false);

    // The body is the event: IDs and enum values – not the protocol text with the name.
    const payload = webhookPayloadSchema.parse(JSON.parse(request.body));
    expect(payload).toMatchObject({
      id: eventId,
      type: 'contact.created',
      version: 1,
      data: { kind: 'organization', roles: ['customer'] },
    });
    expect(request.body).not.toContain('Holzwerk');

    const hooks = webhookListResponseSchema.parse(
      await (await t.call('GET', '/api-access/webhooks', { session: t.sessions.owner })).json(),
    );
    expect(hooks.items.find((hook) => hook.id === created.webhook.id)).toMatchObject({
      lastSuccessAt: t.bed.clock.now().toISOString(),
      consecutiveFailures: 0,
    });
  });

  it('plans nothing for webhooks that did not subscribe, are paused or deleted', async () => {
    const other1 = await receiverHook(['invoice.paid']);
    const paused = await receiverHook(['contact.created']);
    await t.call('POST', `/api-access/webhooks/${paused.webhook.id}/pause`, {
      session: t.sessions.owner,
    });
    const deleted = await receiverHook(['contact.created']);
    await t.call('DELETE', `/api-access/webhooks/${deleted.webhook.id}`, {
      session: t.sessions.owner,
    });
    await emitContactCreated();
    expect(await deliveriesOf(other1.webhook.id)).toEqual([]);
    expect(await deliveriesOf(paused.webhook.id)).toEqual([]);
    expect(await deliveriesOf(deleted.webhook.id)).toEqual([]);
  });

  it('plans an event once per webhook, even when the handler runs twice', async () => {
    const created = await receiverHook();
    const eventId = await emitContactCreated();
    const [event] = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.outboxEvents).where(eq(schema.outboxEvents.id, eventId)),
    );
    if (!event) throw new Error('event missing');
    const again = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      planDeliveries(ctx, {
        id: event.id,
        type: event.type,
        version: event.version,
        workspaceId: event.workspaceId,
        occurredAt: event.occurredAt.toISOString(),
        actor: { kind: 'job' },
        entity: { type: event.entityType, id: event.entityId },
        payload: event.payload,
      }),
    );
    expect(again).toBe(0);
    expect(await deliveriesOf(created.webhook.id)).toHaveLength(1);
  });

  it('retries with growing pauses and gives up after the last attempt', async () => {
    const created = await receiverHook();
    receiver.respond = { status: 500 };
    await emitContactCreated();
    const [delivery] = await deliveriesOf(created.webhook.id);
    const id = delivery?.id ?? '';
    for (let attempt = 1; attempt < MAX_WEBHOOK_ATTEMPTS; attempt += 1) {
      expect(await deliver(id)).toBe('pending');
    }
    expect(await deliver(id)).toBe('failed');
    const [after] = await deliveriesOf(created.webhook.id);
    expect(after).toMatchObject({
      status: 'failed',
      attempts: MAX_WEBHOOK_ATTEMPTS,
      failureKind: 'http_status',
      responseStatus: 500,
      nextAttemptAt: null,
    });
    expect(await deliver(id)).toBe('skipped');
    const list = webhookDeliveryListResponseSchema.parse(
      await (
        await t.call('GET', `/api-access/webhooks/${created.webhook.id}/deliveries`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    expect(list.items[0]).toMatchObject({ status: 'failed', attempts: MAX_WEBHOOK_ATTEMPTS });
    expect(JSON.stringify(list)).not.toContain(created.secret);
  });

  it(`pauses the webhook after ${String(WEBHOOK_MAX_CONSECUTIVE_FAILURES)} failed attempts in a row and shows it`, async () => {
    const created = await receiverHook();
    receiver.respond = { status: 503 };
    let attempts = 0;
    while (attempts < WEBHOOK_MAX_CONSECUTIVE_FAILURES) {
      await emitContactCreated();
      const pending = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
        ctx.db
          .select({ id: schema.webhookDeliveries.id })
          .from(schema.webhookDeliveries)
          .where(
            and(
              eq(schema.webhookDeliveries.webhookId, created.webhook.id),
              eq(schema.webhookDeliveries.status, 'pending'),
              isNull(schema.webhookDeliveries.lastAttemptAt),
            ),
          ),
      );
      for (const row of pending) {
        if (attempts >= WEBHOOK_MAX_CONSECUTIVE_FAILURES) break;
        await deliver(row.id);
        attempts += 1;
      }
    }
    const hook = webhookListResponseSchema
      .parse(
        await (await t.call('GET', '/api-access/webhooks', { session: t.sessions.owner })).json(),
      )
      .items.find((item) => item.id === created.webhook.id);
    expect(hook).toMatchObject({
      status: 'paused',
      pausedReason: 'failures',
      consecutiveFailures: WEBHOOK_MAX_CONSECUTIVE_FAILURES,
    });

    // Paused: new events plan nothing; pending retries end without sending.
    const before = receiver.received.length;
    await emitContactCreated();
    const stillPending = (await deliveriesOf(created.webhook.id)).filter(
      (row) => row.status === 'pending',
    );
    for (const row of stillPending) expect(await deliver(row.id)).toBe('failed');
    expect(receiver.received.length).toBe(before);

    // A test delivery still reaches a paused webhook; resuming starts the count from zero.
    receiver.respond = { status: 200 };
    const ping = await t.call('POST', `/api-access/webhooks/${created.webhook.id}/test`, {
      session: t.sessions.owner,
    });
    expect(ping.status).toBe(202);
    const { delivery } = webhookTestResponseSchema.parse(await ping.json());
    expect(delivery).toMatchObject({ eventType: 'webhook.ping', status: 'pending', eventId: null });
    expect(await deliver(delivery.id)).toBe('succeeded');
    const resumed = await t.call('POST', `/api-access/webhooks/${created.webhook.id}/resume`, {
      session: t.sessions.owner,
    });
    expect(webhookSchema.parse(await resumed.json())).toMatchObject({
      status: 'active',
      pausedReason: null,
      consecutiveFailures: 0,
    });
  });

  it('runs the queued job with settle() for a test delivery', async () => {
    const created = await receiverHook();
    const ping = await t.call('POST', `/api-access/webhooks/${created.webhook.id}/test`, {
      session: t.sessions.owner,
    });
    expect(ping.status).toBe(202);
    await t.bed.settle();
    expect(receiver.received.at(-1)?.headers[WEBHOOK_EVENT_HEADER.toLowerCase()]).toBe(
      'webhook.ping',
    );
  });
});

describe('management', () => {
  it('changes target and events, checking the new target', async () => {
    const created = await createHook({
      url: 'https://hooks.billjack.example/a',
      events: ['invoice.paid'],
    });
    const refused = await t.call('PATCH', `/api-access/webhooks/${created.webhook.id}`, {
      session: t.sessions.owner,
      body: { url: 'https://intern.billjack.example/b' },
    });
    expect(refused.status).toBe(422);
    const changed = await t.call('PATCH', `/api-access/webhooks/${created.webhook.id}`, {
      session: t.sessions.owner,
      body: { url: 'https://hooks.billjack.example/b', events: ['receipt.finalized'] },
    });
    expect(webhookSchema.parse(await changed.json())).toMatchObject({
      url: 'https://hooks.billjack.example/b',
      events: ['receipt.finalized'],
    });
    const empty = await t.call('PATCH', `/api-access/webhooks/${created.webhook.id}`, {
      session: t.sessions.owner,
      body: {},
    });
    expect(empty.status).toBe(400);
  });

  it('rotates the secret: the new one appears once, the old one no longer verifies', async () => {
    const created = await receiverHook();
    const rotated = await t.call(
      'POST',
      `/api-access/webhooks/${created.webhook.id}/rotate-secret`,
      {
        session: t.sessions.owner,
      },
    );
    expect(rotated.status).toBe(200);
    const { secret } = webhookWithSecretResponseSchema.parse(await rotated.json());
    expect(secret).not.toBe(created.secret);
    await emitContactCreated();
    const [delivery] = await deliveriesOf(created.webhook.id);
    await deliver(delivery?.id ?? '');
    const request = receiver.received.at(-1);
    const header = String(request?.headers[WEBHOOK_SIGNATURE_HEADER.toLowerCase()]);
    const nowSeconds = Math.floor(t.bed.clock.now().getTime() / 1000);
    const body = request?.body ?? '';
    expect(verifyWebhookSignature({ secret, header, body, nowSeconds })).toBe(true);
    expect(verifyWebhookSignature({ secret: created.secret, header, body, nowSeconds })).toBe(
      false,
    );
  });

  it('deletes a webhook: gone from the list, its protocol kept', async () => {
    const created = await createHook({
      url: 'https://hooks.billjack.example/c',
      events: ['invoice.paid'],
    });
    const response = await t.call('DELETE', `/api-access/webhooks/${created.webhook.id}`, {
      session: t.sessions.owner,
    });
    expect(response.status).toBe(204);
    const list = webhookListResponseSchema.parse(
      await (await t.call('GET', '/api-access/webhooks', { session: t.sessions.owner })).json(),
    );
    expect(list.items.some((item) => item.id === created.webhook.id)).toBe(false);
    expect(
      (
        await t.call('POST', `/api-access/webhooks/${created.webhook.id}/test`, {
          session: t.sessions.owner,
        })
      ).status,
    ).toBe(404);
  });

  it('is for owners only, needs a fresh check to create, and refuses tokens', async () => {
    const body = { url: 'https://hooks.billjack.example/d', events: ['invoice.paid'] };
    expect(
      (await t.call('POST', '/api-access/webhooks', { session: t.sessions.member, body })).status,
    ).toBe(403);
    expect(
      (await t.call('GET', '/api-access/webhooks', { session: t.sessions.member })).status,
    ).toBe(403);
    expect((await t.call('GET', '/api-access/webhooks')).status).toBe(401);
    const stale = t.bed.signIn(t.bed.users.owner, {
      authenticatedAt: new Date(t.bed.clock.now().getTime() - 11 * 60_000),
    });
    expect((await t.call('POST', '/api-access/webhooks', { session: stale, body })).status).toBe(
      401,
    );
    const token = await t.call('POST', '/api-access/tokens', {
      session: t.sessions.owner,
      body: { name: 'Alles', scopes: ['read', 'draft', 'finalize', 'send', 'bank'] },
    });
    const { secret } = (await token.json()) as { secret: string };
    expect((await t.call('GET', '/api-access/webhooks', { token: secret })).status).toBe(403);
    expect((await t.call('POST', '/api-access/webhooks', { token: secret, body })).status).toBe(
      403,
    );
  });

  it('keeps workspaces apart: 404 for a webhook of another workspace', async () => {
    const created = await createHook({
      url: 'https://hooks.billjack.example/e',
      events: ['invoice.paid'],
    });
    for (const [method, path] of [
      ['PATCH', `/api-access/webhooks/${created.webhook.id}`],
      ['DELETE', `/api-access/webhooks/${created.webhook.id}`],
      ['POST', `/api-access/webhooks/${created.webhook.id}/pause`],
      ['POST', `/api-access/webhooks/${created.webhook.id}/resume`],
      ['POST', `/api-access/webhooks/${created.webhook.id}/rotate-secret`],
      ['POST', `/api-access/webhooks/${created.webhook.id}/test`],
      ['GET', `/api-access/webhooks/${created.webhook.id}/deliveries`],
    ] as const) {
      const response = await t.call(method, path, {
        session: t.sessions.ownerB,
        ...(method === 'PATCH' ? { body: { description: 'Fremd' } } : {}),
      });
      expect({ path, method, status: response.status }).toEqual({ path, method, status: 404 });
    }
    const listB = webhookListResponseSchema.parse(
      await (await t.call('GET', '/api-access/webhooks', { session: t.sessions.ownerB })).json(),
    );
    expect(listB.items).toEqual([]);
  });

  it('pages the delivery protocol and refuses a foreign cursor', async () => {
    const created = await receiverHook();
    for (let i = 0; i < 3; i += 1) {
      await t.call('POST', `/api-access/webhooks/${created.webhook.id}/test`, {
        session: t.sessions.owner,
      });
    }
    const first = webhookDeliveryListResponseSchema.parse(
      await (
        await t.call('GET', `/api-access/webhooks/${created.webhook.id}/deliveries?limit=2`, {
          session: t.sessions.owner,
        })
      ).json(),
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toBeDefined();
    const second = webhookDeliveryListResponseSchema.parse(
      await (
        await t.call(
          'GET',
          `/api-access/webhooks/${created.webhook.id}/deliveries?limit=2&cursor=${first.nextCursor ?? ''}`,
          { session: t.sessions.owner },
        )
      ).json(),
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeUndefined();
    const bad = await t.call(
      'GET',
      `/api-access/webhooks/${created.webhook.id}/deliveries?cursor=abc`,
      { session: t.sessions.owner },
    );
    expect(bad.status).toBe(400);
  });

  it('allows at most ten webhooks per workspace', async () => {
    const session = t.bed.signIn(t.bed.users.ownerB, { activeWorkspaceId: t.bed.workspaces.b.id });
    for (let i = 0; i < 10; i += 1) {
      await createHook(
        { url: `https://hooks.billjack.example/${String(i)}`, events: ['invoice.paid'] },
        session,
      );
    }
    const response = await t.call('POST', '/api-access/webhooks', {
      session,
      body: { url: 'https://hooks.billjack.example/elf', events: ['invoice.paid'] },
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('WEBHOOK_LIMIT_REACHED');
  });
});
