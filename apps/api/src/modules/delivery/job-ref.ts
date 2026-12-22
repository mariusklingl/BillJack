// Name and data of the job that delivers a message. Services enqueue with `sendMailJobRef` (the
// queue needs only name and schema); the module registers the job with its transport
// (`createSendMailJob` in `job.ts`).
import { idSchema } from '@billjack/contracts';
import { z } from 'zod';
import type { WorkspaceJob } from '../../kernel/index.ts';

export const SEND_MAIL_JOB = 'delivery.send_mail';

export const sendMailJobSchema = z.object({ messageId: idSchema });
export type SendMailJobData = z.infer<typeof sendMailJobSchema>;

/**
 * Retries of the queue only for unexpected errors (database); a failed delivery is retried by the
 * module itself with its own pauses, visible in the message (`deliver.ts`).
 */
export const SEND_MAIL_JOB_RETRY_LIMIT = 2;

export const sendMailJobRef: WorkspaceJob<SendMailJobData> = {
  name: SEND_MAIL_JOB,
  scope: 'workspace',
  schema: sendMailJobSchema,
  retryLimit: SEND_MAIL_JOB_RETRY_LIMIT,
  handle: () => Promise.reject(new Error('Register the job with createSendMailJob')),
};
