// Acceptance: outbox, dispatcher, at-most-once handler runs, retries and transactional jobs
// (docs/architecture.md §5, §11) – against a real database and a real job queue.
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runAsSystem } from '../ctx/unit-of-work.ts';
import { CRON_TICK } from '../jobs/envelope.ts';
import { listFailedJobs } from '../jobs/runner.ts';
import { ProbeCreated } from '../testing/probe-module.ts';
import { startTestbed, type Testbed } from '../testing/testbed.ts';
import { deliverEvent } from './dispatcher.ts';

let bed: Testbed;
let session: string;

beforeAll(async () => {
  bed = await startTestbed();
  session = bed.signIn(bed.users.owner);
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

beforeEach(async () => {
  await bed.settle();
  bed.probe.state.recorded.length = 0;
  bed.probe.state.remembered.length = 0;
  bed.probe.state.flakyAttempts = 0;
  bed.probe.state.flakyFailures = 0;
});

const allEvents = () =>
  runAsSystem(bed.runtime, 'test', (system) => system.db.select().from(schema.outboxEvents));

async function createItem(name: string): Promise<string> {
  const response = await bed.request('/api/v1/probe/items', {
    method: 'POST',
    session,
    body: { name },
  });
  expect(response.status).toBe(201);
  return ((await response.json()) as { itemId: string }).itemId;
}

describe('outbox', () => {
  it('writes the event with actor, entity, summary and request ID in the request transaction', async () => {
    const itemId = await createItem('Anfrage Ferienwohnung');
    const events = (await allEvents()).filter((event) => event.entityId === itemId);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      workspaceId: bed.workspaces.a.id,
      type: 'probe.created',
      version: 1,
      actorKind: 'user',
      actorId: bed.users.owner.id,
      entityType: 'probe_item',
      summary: 'Probe Anfrage Ferienwohnung angelegt',
      payload: { itemId, name: 'Anfrage Ferienwohnung' },
    });
    expect(events[0]?.requestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('keeps no event and no job when the transaction fails (thrown error)', async () => {
    const before = (await allEvents()).length;
    const response = await bed.request('/api/v1/probe/fail', { method: 'POST', session });
    expect(response.status).toBe(500);
    expect((await allEvents()).length).toBe(before);
    await bed.settle();
    expect(bed.probe.state.remembered).toEqual([]);
    expect(bed.probe.state.recorded).toEqual([]);
  });

  it('keeps no event and no job when the handler answers with an error status', async () => {
    const before = (await allEvents()).length;
    const response = await bed.request('/api/v1/probe/items/rejected', { method: 'POST', session });
    expect(response.status).toBe(422);
    expect((await allEvents()).length).toBe(before);
    await bed.settle();
    expect(bed.probe.state.remembered).toEqual([]);
  });

  it('rejects an invalid payload before anything is written', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) =>
        ctx.emit(
          ProbeCreated,
          { itemId: 'nope', name: 'x' },
          { entity: { type: 'probe_item', id: bed.workspaces.a.id }, summary: 'x' },
        ),
      ),
    ).rejects.toThrow();
  });
});

describe('delivery', () => {
  it('delivers a committed event to every handler and marks it dispatched', async () => {
    const itemId = await createItem('Zustellung');
    await bed.settle();
    const [event] = (await allEvents()).filter((e) => e.entityId === itemId);
    expect(event?.dispatchedAt).not.toBeNull();
    expect(bed.probe.state.recorded).toEqual([event?.id]);
    expect(bed.probe.state.remembered).toEqual([{ workspaceId: bed.workspaces.a.id, itemId }]);
    const deliveries = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .select()
        .from(schema.eventDeliveries)
        .where(eq(schema.eventDeliveries.eventId, event?.id ?? '')),
    );
    expect(deliveries.map((d) => d.handler).sort()).toEqual([
      'kernel.audit',
      'probe.flaky',
      'probe.record',
    ]);
  });

  it('runs a handler only once when the same delivery arrives twice', async () => {
    const itemId = await createItem('Doppelt');
    await bed.settle();
    const [event] = (await allEvents()).filter((e) => e.entityId === itemId);
    const data = { eventId: event?.id, workspaceId: bed.workspaces.a.id, handler: 'probe.record' };
    expect(await deliverEvent(bed.runtime, bed.handlers, data)).toBe('already_delivered');
    expect(await deliverEvent(bed.runtime, bed.handlers, data)).toBe('already_delivered');
    expect(bed.probe.state.recorded).toEqual([event?.id]);
  });

  it('retries a failing handler without blocking the other handlers', async () => {
    bed.probe.state.flakyFailures = 1;
    await createItem('Wackelig');
    await bed.settle();
    expect(bed.probe.state.flakyAttempts).toBe(2);
    expect(bed.probe.state.recorded).toHaveLength(1);
  });

  it('shows a delivery as failed once the retries are used up', async () => {
    bed.probe.state.flakyFailures = 100;
    const itemId = await createItem('Kaputt');
    await bed.settle();
    // retryLimit 2 in the testbed: one attempt plus two retries.
    expect(bed.probe.state.flakyAttempts).toBe(3);
    expect(bed.probe.state.recorded).toHaveLength(1);
    const [event] = (await allEvents()).filter((e) => e.entityId === itemId);
    const failed = await listFailedJobs(bed.queue, bed.jobs, { workspaceId: bed.workspaces.a.id });
    expect(failed).toContainEqual(
      expect.objectContaining({
        name: 'kernel.event_delivery',
        workspaceId: bed.workspaces.a.id,
        retryCount: 2,
      }),
    );
    expect(failed.length).toBeGreaterThan(0);
    expect(event).toBeDefined();
  });
});

describe('jobs', () => {
  it('validates job data at enqueue', async () => {
    await expect(
      bed.inWorkspace(bed.workspaces.a, (ctx) =>
        ctx.enqueue(bed.probe.rememberJob, { itemId: 'not-a-uuid' }),
      ),
    ).rejects.toThrow();
  });

  it('drops a job enqueued in a transaction that rolls back', async () => {
    const itemId = '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b';
    await expect(
      bed.inWorkspace(bed.workspaces.a, async (ctx) => {
        await ctx.enqueue(bed.probe.rememberJob, { itemId });
        throw new Error('abort');
      }),
    ).rejects.toThrow('abort');
    await bed.settle();
    expect(bed.probe.state.remembered).toEqual([]);
  });

  it('runs a job enqueued in a committed transaction in its workspace', async () => {
    const itemId = '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5c';
    await bed.inWorkspace(bed.workspaces.b, (ctx) =>
      ctx.enqueue(bed.probe.rememberJob, { itemId }),
    );
    await bed.settle();
    expect(bed.probe.state.remembered).toEqual([{ workspaceId: bed.workspaces.b.id, itemId }]);
  });

  it('fans a workspace cron job out to every active workspace', async () => {
    const table = schema.idempotencyKeys;
    for (const workspace of [bed.workspaces.a, bed.workspaces.b]) {
      await bed.inWorkspace(workspace, (ctx) =>
        ctx.db.insert(table).values({
          workspaceId: workspace.id,
          key: 'expired-key-0001',
          actorId: bed.users.owner.id,
          method: 'POST',
          path: '/api/v1/probe/items',
          requestHash: 'a'.repeat(64),
          createdAt: new Date('2027-01-01T00:00:00Z'),
          expiresAt: new Date('2027-01-02T00:00:00Z'),
        }),
      );
    }
    // What the cron schedule sends every hour.
    await bed.queue.sendMany('kernel.idempotency_cleanup', [{ data: CRON_TICK }]);
    await bed.settle();
    for (const workspace of [bed.workspaces.a, bed.workspaces.b]) {
      const rows = await bed.inWorkspace(workspace, (ctx) => ctx.db.select().from(table));
      expect(rows.filter((row) => row.key === 'expired-key-0001')).toEqual([]);
    }
  });
});
