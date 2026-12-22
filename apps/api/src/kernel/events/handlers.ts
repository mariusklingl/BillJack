// The handlers the dispatcher knows: those of the modules plus the kernel's own (audit).
import type { EventEnvelope } from '@billjack/contracts';
import type { schema } from '@billjack/db';
import type { Ctx, EventHandler } from '../contract.ts';
import { assertQualifiedName } from '../jobs/envelope.ts';

/** An event as stored in `outbox_events`. */
export type StoredEvent = typeof schema.outboxEvents.$inferSelect;

/** Kernel-internal form of a handler; module handlers are adapted to it. */
export interface KernelHandler {
  readonly name: string;
  accepts(type: string, version: number): boolean;
  run(ctx: Ctx, event: StoredEvent): Promise<void>;
}

/** What a module handler receives: the stored event with its payload checked against the schema. */
export function toEnvelope<Payload>(event: StoredEvent, payload: Payload) {
  return {
    id: event.id,
    type: event.type,
    version: event.version,
    workspaceId: event.workspaceId,
    occurredAt: event.occurredAt.toISOString(),
    actor: {
      kind: event.actorKind,
      ...(event.actorId === null ? {} : { id: event.actorId }),
      ...(event.actorLabel === null ? {} : { label: event.actorLabel }),
    },
    entity: { type: event.entityType, id: event.entityId },
    ...(event.requestId === null ? {} : { requestId: event.requestId }),
    payload,
  };
}

export function fromModuleHandler(handler: EventHandler): KernelHandler {
  return {
    name: handler.name,
    accepts: (type, version) => type === handler.event.type && version === handler.event.version,
    run: async (ctx, event) => {
      const payload: unknown = handler.event.schema.parse(event.payload);
      const envelope: EventEnvelope = { ...toEnvelope(event, payload), type: handler.event.type };
      await handler.handle(ctx, envelope);
    },
  };
}

export class HandlerIndex {
  readonly #byName = new Map<string, KernelHandler>();

  constructor(handlers: readonly KernelHandler[]) {
    for (const handler of handlers) {
      assertQualifiedName('event handler', handler.name);
      if (this.#byName.has(handler.name)) {
        throw new Error(`Event handler "${handler.name}" is registered twice`);
      }
      this.#byName.set(handler.name, handler);
    }
  }

  byName(name: string): KernelHandler | undefined {
    return this.#byName.get(name);
  }

  forEvent(type: string, version: number): KernelHandler[] {
    return [...this.#byName.values()].filter((handler) => handler.accepts(type, version));
  }
}
