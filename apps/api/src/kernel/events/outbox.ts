// Writing an event: in the same transaction as the change it describes (outbox pattern,
// docs/architecture.md §6). Delivery happens after commit, by the dispatcher in the worker.
import type { EventDefinition, EventPayload } from '@billjack/contracts';
import { schema, uuidv7, type Tx } from '@billjack/db';
import { z } from 'zod';
import type { Actor, AuditMeta, Clock } from '../contract.ts';

const auditMetaSchema = z.object({
  entity: z.object({
    type: z
      .string()
      .regex(/^[a-z][a-z0-9_]*$/)
      .max(60),
    id: z.uuid(),
  }),
  summary: z.string().trim().min(1).max(500),
  diff: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })).optional(),
});

/** How an actor is stored in `outbox_events` and `audit_log`. */
export function actorColumns(actor: Actor): {
  actorKind: Actor['kind'];
  actorId: string | null;
  actorLabel: string | null;
} {
  switch (actor.kind) {
    case 'user':
      return { actorKind: 'user', actorId: actor.userId, actorLabel: null };
    case 'api_token':
      return { actorKind: 'api_token', actorId: actor.tokenId, actorLabel: null };
    case 'job':
      return { actorKind: 'job', actorId: null, actorLabel: actor.name };
  }
}

export interface EmitContext {
  readonly workspaceId: string;
  readonly actor: Actor;
  readonly requestId: string;
  readonly clock: Pick<Clock, 'now'>;
}

/**
 * Validates payload and audit data and writes the event to the outbox. A payload that does not
 * match its schema is a programming error and aborts the whole unit of work.
 */
export async function writeOutboxEvent<Definition extends EventDefinition>(
  tx: Tx,
  context: EmitContext,
  definition: Definition,
  payload: EventPayload<Definition>,
  audit: AuditMeta,
): Promise<string> {
  const parsedPayload: unknown = definition.schema.parse(payload);
  const meta = auditMetaSchema.parse(audit);
  const occurredAt = context.clock.now();
  const id = uuidv7(occurredAt.getTime());
  await tx.insert(schema.outboxEvents).values({
    id,
    workspaceId: context.workspaceId,
    type: definition.type,
    version: definition.version,
    payload: parsedPayload ?? {},
    occurredAt,
    ...actorColumns(context.actor),
    requestId: context.requestId,
    entityType: meta.entity.type,
    entityId: meta.entity.id,
    summary: meta.summary,
    diff: meta.diff ?? null,
  });
  return id;
}
