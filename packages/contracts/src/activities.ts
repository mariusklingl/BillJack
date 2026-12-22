import { z } from 'zod';
import { centsSchema, idSchema, instantSchema } from './common.ts';
import { correctionKindSchema, documentKindSchema } from './documents.ts';
import { actorKindSchema } from './events/define.ts';

// Activities (PLT-06, CON-09): what happened to a contact or a document, in
// one shape for the timeline. They are written from events, never changed and never deleted. An
// activity carries a kind, a time, the actor and ids – no names and no texts of documents.

/** What an activity is about; a correction is an invoice row (`ref.documentKind`). */
export const ACTIVITY_ENTITY_TYPES = ['contact', 'invoice', 'receipt'] as const;
export const activityEntityTypeSchema = z.enum(ACTIVITY_ENTITY_TYPES);
export type ActivityEntityType = z.infer<typeof activityEntityTypeSchema>;

export const ACTIVITY_KINDS = [
  'contact_created',
  'contact_updated',
  'contact_archived',
  'contact_unarchived',
  /** An invoice, correction or receipt was finalized. */
  'document_finalized',
  /** The mail with the document was accepted by the server. */
  'document_sent',
  'document_send_failed',
  /** An amount was allocated to the document (payment, refund, write-off, discount). */
  'payment_allocated',
  /** An allocation was released by a counter-entry. */
  'payment_released',
  /** The open amount reached 0. */
  'document_paid',
  /** The document was cancelled (Storno of an invoice, cancelled receipt). */
  'document_cancelled',
  /** A correction took effect on the invoice. */
  'document_corrected',
  /** A recurring invoice created this invoice. */
  'recurring_run',
] as const;
export const activityKindSchema = z.enum(ACTIVITY_KINDS);
export type ActivityKind = z.infer<typeof activityKindSchema>;

/** Small facts of an activity; every field is optional, none is a free text. */
export const activityRefSchema = z
  .object({
    documentKind: documentKindSchema.optional(),
    /** The number of the document – an identifier the system assigned, not a text. */
    number: z.string().max(60).optional(),
    amountCents: centsSchema.optional(),
    openCents: centsSchema.optional(),
    /** A related record: the correction of an invoice, the invoice of a recurring run. */
    relatedId: idSchema.optional(),
    correctionKind: correctionKindSchema.optional(),
    allocationKind: z.string().max(40).optional(),
    allocationSource: z.string().max(40).optional(),
    /** Fields a contact update changed (names of fields, no values). */
    fields: z.array(z.string().max(60)).max(40).optional(),
  })
  .strict();
export type ActivityRef = z.infer<typeof activityRefSchema>;

export const activitySchema = z.object({
  id: idSchema,
  entityType: activityEntityTypeSchema,
  entityId: idSchema,
  /** The contact the document belongs to, when it has one: the activity shows on its timeline, too. */
  contactId: idSchema.nullable(),
  kind: activityKindSchema,
  occurredAt: instantSchema,
  actor: z.object({
    kind: actorKindSchema,
    id: idSchema.optional(),
    /** Name of the job when `kind` is `job`. */
    label: z.string().optional(),
  }),
  ref: activityRefSchema,
});
export type Activity = z.infer<typeof activitySchema>;

export const ACTIVITY_PAGE_MAX = 200;

/**
 * `GET /activities?entityType=&entityId=` – newest first. For a contact the list also holds the
 * activities of its documents.
 */
export const activityListQuerySchema = z.object({
  entityType: activityEntityTypeSchema,
  entityId: idSchema,
  limit: z.coerce.number().int().min(1).max(ACTIVITY_PAGE_MAX).default(20),
});
export type ActivityListQuery = z.infer<typeof activityListQuerySchema>;

export const activityListResponseSchema = z.object({
  items: z.array(activitySchema),
  /** All activities of the record, also those beyond `limit`. */
  total: z.number().int().min(0),
});
export type ActivityListResponse = z.infer<typeof activityListResponseSchema>;
