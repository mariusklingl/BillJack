import { z } from 'zod';
import { idSchema, instantSchema } from '../common.ts';

/**
 * A versioned event (docs/architecture.md §6). The payload carries IDs and a few key
 * values, never whole records and never secrets.
 */
export interface EventDefinition<
  Type extends string = string,
  Schema extends z.ZodType = z.ZodType,
> {
  readonly type: Type;
  readonly version: number;
  readonly schema: Schema;
}

export type EventPayload<Definition extends EventDefinition> = z.infer<Definition['schema']>;

const EVENT_TYPE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/**
 * Declares an event. Names are `<module>.<what_happened>` in the past tense
 * (`invoice.finalized`). A changed payload needs a new version; old versions stay
 * readable as long as undelivered events may exist.
 */
export function defineEvent<const Type extends string, Schema extends z.ZodType>(
  type: Type,
  version: number,
  schema: Schema,
): EventDefinition<Type, Schema> {
  if (!EVENT_TYPE.test(type)) throw new Error(`Invalid event type: ${type}`);
  if (!Number.isInteger(version) || version < 1) {
    throw new Error(`Invalid event version for ${type}: ${String(version)}`);
  }
  return Object.freeze({ type, version, schema });
}

export const ACTOR_KINDS = ['user', 'api_token', 'job'] as const;
export const actorKindSchema = z.enum(ACTOR_KINDS);
export type ActorKind = z.infer<typeof actorKindSchema>;

/** What a handler receives: the stored event with its context. */
export const eventEnvelopeSchema = z.object({
  id: idSchema,
  type: z.string(),
  version: z.number().int().min(1),
  workspaceId: idSchema,
  occurredAt: instantSchema,
  actor: z.object({
    kind: actorKindSchema,
    /** User or API token; absent for jobs. */
    id: idSchema.optional(),
    /** Name of the job when `kind` is `job`. */
    label: z.string().optional(),
  }),
  entity: z.object({ type: z.string(), id: idSchema }),
  requestId: z.string().optional(),
  payload: z.unknown(),
});

export type EventEnvelope<Definition extends EventDefinition = EventDefinition> = Omit<
  z.infer<typeof eventEnvelopeSchema>,
  'payload' | 'type'
> & { type: Definition['type']; payload: EventPayload<Definition> };
