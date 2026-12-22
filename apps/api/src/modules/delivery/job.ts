// The job that delivers queued messages, bound to the module's transport.
import type { WorkspaceJob } from '../../kernel/index.ts';
import { deliverMessage } from './deliver.ts';
import type { DeliveryDeps } from './deps.ts';
import { sendMailJobRef, type SendMailJobData } from './job-ref.ts';

export { sendMailJobRef };

export function createSendMailJob(deps: DeliveryDeps): WorkspaceJob<SendMailJobData> {
  return {
    ...sendMailJobRef,
    handle: async (ctx, data) => {
      await deliverMessage(ctx, deps, data.messageId);
    },
  };
}
