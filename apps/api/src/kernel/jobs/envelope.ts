// What the kernel stores as job data: the module's data plus the workspace it belongs to.
// The module's part is validated against the job's schema when enqueued and again before the
// handler runs (the queue is a database table – never trust what comes back from it).
import { z } from 'zod';

export const jobEnvelopeSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('run'),
    /** Set for workspace jobs; absent for system jobs. */
    workspaceId: z.uuid().optional(),
    requestId: z.string().min(1).max(200),
    data: z.unknown(),
  }),
  /** A tick of a cron schedule; workspace jobs fan out to one run per active workspace. */
  z.object({ kind: z.literal('cron') }),
]);

export type JobEnvelope = z.infer<typeof jobEnvelopeSchema>;

export const CRON_TICK: JobEnvelope = { kind: 'cron' };

const JOB_NAME = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;

/** Job and handler names are `<module>.<purpose>` in snake case. */
export function assertQualifiedName(kind: string, name: string): void {
  if (!JOB_NAME.test(name) || name.length > 100) {
    throw new Error(`Invalid ${kind} name "${name}": expected <module>.<purpose> in snake_case`);
  }
}
