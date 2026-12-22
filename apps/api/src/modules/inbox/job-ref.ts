// Name and data of the job that reads the mailbox. Services enqueue with `fetchJobRef` (the queue
// needs only name and schema); the module registers the job with its reader (`createFetchJob` in
// `fetch.ts`).
import { z } from 'zod';
import type { WorkspaceStepsJob } from '../../kernel/index.ts';

export const FETCH_JOB = 'inbox.fetch';

export const fetchJobSchema = z.object({
  /** "Jetzt abrufen": run regardless of the interval. */
  manual: z.boolean().optional(),
  /** The run before left mails for the next one: continue regardless of the interval. */
  more: z.boolean().optional(),
});
export type FetchJobData = z.infer<typeof fetchJobSchema>;

/** Every 5 minutes; each workspace is read only when its interval (5 … 240 minutes) is due. */
export const FETCH_JOB_CRON = '*/5 * * * *';

/** One queued run per workspace at a time. */
export const fetchSingletonKey = (workspaceId: string): string => `inbox.fetch:${workspaceId}`;

export const fetchJobRef: WorkspaceStepsJob<FetchJobData> = {
  name: FETCH_JOB,
  scope: 'workspace_steps',
  schema: fetchJobSchema,
  cron: FETCH_JOB_CRON,
  // A failed read is recorded by the job itself and waits for the next interval.
  retryLimit: 1,
  handle: () => Promise.reject(new Error('Register the job with createFetchJob')),
};
