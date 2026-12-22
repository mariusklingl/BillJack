import { z } from 'zod';
import { dateSchema, idSchema, instantSchema, pageOf, pageQuerySchema } from '../common.ts';
import { actorKindSchema } from '../events/define.ts';

export const auditEntrySchema = z.object({
  id: idSchema,
  seq: z.number().int().min(1),
  occurredAt: instantSchema,
  actor: z.object({ kind: actorKindSchema, id: idSchema.optional(), name: z.string() }),
  action: z.string(),
  entity: z.object({ type: z.string(), id: idSchema }),
  summary: z.string(),
  diff: z.record(z.string(), z.object({ from: z.unknown(), to: z.unknown() })).optional(),
});
export type AuditEntry = z.infer<typeof auditEntrySchema>;

/** `GET /api/v1/audit` */
export const auditQuerySchema = pageQuerySchema.extend({
  entityType: z.string().max(60).optional(),
  entityId: idSchema.optional(),
  actorId: idSchema.optional(),
  from: dateSchema.optional(),
  to: dateSchema.optional(),
});
export const auditPageSchema = pageOf(auditEntrySchema);

/** `POST /api/v1/audit/verify` – recomputes the hash chain of the workspace. */
export const auditVerifyResponseSchema = z.object({
  ok: z.boolean(),
  entries: z.number().int().min(0),
  /** First sequence number whose hash does not match; absent when the chain is intact. */
  brokenAtSeq: z.number().int().optional(),
});
