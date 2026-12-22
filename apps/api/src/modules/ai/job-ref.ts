// Name and data of the job that reads a receipt. Services enqueue with `extractReceiptJobRef`
// (the queue needs only name and schema); the module registers the job with its provider
// (`createExtractReceiptJob` in `job.ts`).
import { idSchema } from '@billjack/contracts';
import { z } from 'zod';
import type { WorkspaceJob } from '../../kernel/index.ts';

export const EXTRACT_RECEIPT_JOB = 'ai.extract_receipt';

export const extractReceiptJobSchema = z.object({
  receiptId: idSchema,
  /** Queued by the inbox for a known sender: limited to the inbox's share of the monthly limit. */
  inboxAutomatic: z.boolean().optional(),
});
export type ExtractReceiptJobData = z.infer<typeof extractReceiptJobSchema>;

/**
 * Retries of the queue only for unexpected errors (database): a failed call is recorded and not
 * repeated on its own – every call counts against the limit; reading again is a click.
 */
export const extractReceiptJobRef: WorkspaceJob<ExtractReceiptJobData> = {
  name: EXTRACT_RECEIPT_JOB,
  scope: 'workspace',
  schema: extractReceiptJobSchema,
  retryLimit: 1,
  handle: () => Promise.reject(new Error('Register the job with createExtractReceiptJob')),
};
