// From an event to webhook deliveries: one handler per subscribable event type plans a delivery
// for every active webhook that subscribed to it and queues the job that sends it. The body is
// the event as it was stored – IDs, amounts, dates and enum values (docs/architecture.md §6) –
// never the audit summary, which may name people or documents.
import {
  apiAccessEvents,
  bankingEvents,
  catalogEvents,
  categoryEvents,
  contactEvents,
  correctionEvents,
  invoiceEvents,
  kernelEvents,
  mailEvents,
  receiptEvents,
  settingsEvents,
  WEBHOOK_EVENT_TYPES,
  type EventDefinition,
  type EventEnvelope,
  type WebhookPayload,
} from '@billjack/contracts';
import { uuidv7 } from '@billjack/db';
import type { Ctx, EventHandler } from '../../kernel/index.ts';
import { deliverWebhookJobRef } from './job-ref.ts';
import * as repo from './repo.ts';

const ALL_EVENTS: readonly EventDefinition[] = [
  apiAccessEvents,
  bankingEvents,
  catalogEvents,
  categoryEvents,
  contactEvents,
  correctionEvents,
  invoiceEvents,
  kernelEvents,
  mailEvents,
  receiptEvents,
  settingsEvents,
].flatMap((namespace): EventDefinition[] =>
  Object.values(namespace).filter(
    (value): value is EventDefinition =>
      typeof value === 'object' && value !== null && 'type' in value && 'schema' in value,
  ),
);

const subscribable = new Set<string>(WEBHOOK_EVENT_TYPES);

/** The definitions behind `WEBHOOK_EVENT_TYPES` – a type without definition fails at start-up. */
export function webhookEventDefinitions(): EventDefinition[] {
  const definitions = ALL_EVENTS.filter((definition) => subscribable.has(definition.type));
  const found = new Set(definitions.map((definition) => definition.type));
  const missing = WEBHOOK_EVENT_TYPES.filter((type) => !found.has(type));
  if (missing.length > 0) throw new Error(`No event definition for ${missing.join(', ')}`);
  return definitions;
}

export async function planDeliveries(ctx: Ctx, event: EventEnvelope): Promise<number> {
  const subscribers = await repo.listSubscribers(ctx, event.type);
  const body: WebhookPayload = {
    id: event.id,
    type: event.type,
    version: event.version,
    occurredAt: event.occurredAt,
    entity: event.entity,
    data: event.payload,
  };
  let planned = 0;
  for (const webhook of subscribers) {
    const now = ctx.clock.now();
    const id = await repo.insertDelivery(ctx, {
      id: uuidv7(now.getTime()),
      webhookId: webhook.id,
      eventId: event.id,
      eventType: event.type,
      body,
      createdAt: now,
    });
    if (id === null) continue;
    await ctx.enqueue(deliverWebhookJobRef, { deliveryId: id });
    planned += 1;
  }
  return planned;
}

export function webhookHandlers(): EventHandler[] {
  return webhookEventDefinitions().map((definition) => ({
    name: `api_access.webhook_${definition.type.replaceAll('.', '_')}`,
    event: definition,
    handle: async (ctx, event) => {
      await planDeliveries(ctx, event);
    },
  }));
}
