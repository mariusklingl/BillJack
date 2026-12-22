// Name and data of the job that delivers one webhook delivery. Services enqueue with
// `deliverWebhookJobRef` (the queue needs only name and schema); the module registers the job with
// its dependencies (`createDeliverWebhookJob` in `deliver.ts`).
import { idSchema } from '@billjack/contracts';
import { z } from 'zod';
import type { WorkspaceJob } from '../../kernel/index.ts';

export const DELIVER_WEBHOOK_JOB = 'api_access.deliver_webhook';

export const deliverWebhookJobSchema = z.object({ deliveryId: idSchema });
export type DeliverWebhookJobData = z.infer<typeof deliverWebhookJobSchema>;

/**
 * Retries of the queue only for unexpected errors (database); a failed attempt is retried by the
 * module itself with its own pauses, visible in the delivery (`deliver.ts`).
 */
export const deliverWebhookJobRef: WorkspaceJob<DeliverWebhookJobData> = {
  name: DELIVER_WEBHOOK_JOB,
  scope: 'workspace',
  schema: deliverWebhookJobSchema,
  retryLimit: 2,
  handle: () => Promise.reject(new Error('Register the job with createDeliverWebhookJob')),
};
