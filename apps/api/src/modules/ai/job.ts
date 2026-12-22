// The job that reads queued receipts, bound to the module's provider.
import type { WorkspaceJob } from '../../kernel/index.ts';
import type { AiDeps } from './deps.ts';
import { extractReceipt } from './extraction.ts';
import { extractReceiptJobRef, type ExtractReceiptJobData } from './job-ref.ts';

export function createExtractReceiptJob(deps: AiDeps): WorkspaceJob<ExtractReceiptJobData> {
  return {
    ...extractReceiptJobRef,
    handle: async (ctx, data) => {
      await extractReceipt(ctx, deps, data.receiptId, {
        inboxAutomatic: data.inboxAutomatic === true,
      });
    },
  };
}
