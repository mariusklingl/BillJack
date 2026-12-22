// Delivery of events: the dispatcher turns every committed event into one job per handler;
// the delivery job runs one handler in its own unit of work in the event's workspace.
//
//  outbox_events ──dispatch (system scope, SKIP LOCKED)──▶ job kernel.event_delivery
//                                                          { eventId, workspaceId, handler }
//  job ──deliver──▶ Ctx(workspace) ─ insert event_deliveries ─▶ handler.run ─▶ commit
//
// A handler that throws rolls back its delivery row and is retried with a growing delay; after
// the retry limit the job stays visible as failed. Every (event, handler) pair is its own job,
// so one failing handler never blocks another.
import { schema } from '@billjack/db';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { clockFor } from '../clock.ts';
import { runAsSystem, runInWorkspace } from '../ctx/unit-of-work.ts';
import { loadWorkspace } from '../ctx/workspace-info.ts';
import type { KernelRuntime } from '../runtime.ts';
import type { HandlerIndex } from './handlers.ts';

export const EVENT_DELIVERY_QUEUE = 'kernel.event_delivery';

export const deliveryDataSchema = z.object({
  eventId: z.uuid(),
  workspaceId: z.uuid(),
  handler: z.string().min(1).max(100),
});
export type DeliveryData = z.infer<typeof deliveryDataSchema>;

/**
 * Plans a delivery job for every (undelivered event, handler) and marks the events as
 * dispatched – all in one transaction. Several workers may run this concurrently.
 * Returns the number of events dispatched.
 */
export async function dispatchPendingEvents(
  runtime: KernelRuntime,
  handlers: HandlerIndex,
  batchSize = 100,
): Promise<number> {
  return runAsSystem(runtime, 'kernel.dispatcher', async ({ db, clock }) => {
    const events = await db
      .select({
        id: schema.outboxEvents.id,
        workspaceId: schema.outboxEvents.workspaceId,
        type: schema.outboxEvents.type,
        version: schema.outboxEvents.version,
      })
      .from(schema.outboxEvents)
      .where(isNull(schema.outboxEvents.dispatchedAt))
      .orderBy(asc(schema.outboxEvents.occurredAt), asc(schema.outboxEvents.id))
      .limit(batchSize)
      .for('update', { skipLocked: true });
    if (events.length === 0) return 0;

    for (const event of events) {
      for (const handler of handlers.forEvent(event.type, event.version)) {
        const data: DeliveryData = {
          eventId: event.id,
          workspaceId: event.workspaceId,
          handler: handler.name,
        };
        await runtime.jobs.send(db, EVENT_DELIVERY_QUEUE, data, {
          singletonKey: `${event.id}:${handler.name}`,
        });
      }
    }
    await db
      .update(schema.outboxEvents)
      .set({ dispatchedAt: clock.now() })
      .where(
        inArray(
          schema.outboxEvents.id,
          events.map((event) => event.id),
        ),
      );
    return events.length;
  });
}

export type DeliveryResult = 'delivered' | 'already_delivered' | 'skipped';

/**
 * Runs one handler for one event. The delivery row is written in the handler's transaction:
 * if it already exists the handler ran before and is not run again.
 */
export async function deliverEvent(
  runtime: KernelRuntime,
  handlers: HandlerIndex,
  rawData: unknown,
): Promise<DeliveryResult> {
  const data = deliveryDataSchema.parse(rawData);
  const handler = handlers.byName(data.handler);
  const workspace = await loadWorkspace(runtime.db, data.workspaceId);
  if (!handler || !workspace) {
    runtime.logger.error('event delivery skipped', {
      handler: data.handler,
      eventId: data.eventId,
      reason: handler ? 'unknown workspace' : 'unknown handler',
    });
    return 'skipped';
  }

  return runInWorkspace(
    runtime,
    {
      workspaceId: workspace.id,
      actor: { kind: 'job', name: `event:${handler.name}` },
      role: 'owner',
      requestId: `event:${data.eventId}`,
      clock: clockFor(workspace.timezone, runtime.now),
    },
    async (ctx) => {
      const claimed = await ctx.db
        .insert(schema.eventDeliveries)
        .values({ eventId: data.eventId, handler: handler.name, workspaceId: workspace.id })
        .onConflictDoNothing()
        .returning({ eventId: schema.eventDeliveries.eventId });
      if (claimed.length === 0) return 'already_delivered';

      const [event] = await ctx.db
        .select()
        .from(schema.outboxEvents)
        .where(
          and(
            eq(schema.outboxEvents.id, data.eventId),
            eq(schema.outboxEvents.workspaceId, workspace.id),
          ),
        )
        .limit(1);
      if (!event) throw new Error(`Event ${data.eventId} not found in its workspace`);
      await handler.run(ctx, event);
      return 'delivered';
    },
  );
}
