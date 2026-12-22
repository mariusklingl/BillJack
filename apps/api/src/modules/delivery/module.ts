import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type DeliveryDeps } from './deps.ts';
import { createSendMailJob } from './job.ts';
import { deliveryRoutes } from './routes.ts';
import { failedMailItems } from './work-items.ts';
import { deliveryExportSource } from './export-source.ts';
import { deliverySecrets } from './secrets.ts';

/** The module with its mail transport; tests pass one for the mail catcher and an IMAP stand-in. */
export function createDeliveryModule(deps: DeliveryDeps = defaultDeps) {
  return defineModule({
    exportSources: [deliveryExportSource],
    secrets: deliverySecrets,
    name: 'delivery',
    routes: deliveryRoutes(deps),
    jobs: [createSendMailJob(deps)],
    workItems: [failedMailItems],
  });
}

export const deliveryModule = createDeliveryModule();
