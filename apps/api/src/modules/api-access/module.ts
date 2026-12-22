import { defineModule } from '../../kernel/index.ts';
import { createDeliverWebhookJob } from './deliver.ts';
import { defaultDeps, type ApiAccessDeps } from './deps.ts';
import { webhookHandlers } from './fan-out.ts';
import { apiAccessRoutes } from './routes.ts';
import { apiAccessExportSource } from './export-source.ts';
import { apiAccessSecrets } from './secrets.ts';

/** API tokens and webhooks; tests pass dependencies for a receiver on a private address. */
export function createApiAccessModule(deps: ApiAccessDeps = defaultDeps) {
  return defineModule({
    exportSources: [apiAccessExportSource],
    secrets: apiAccessSecrets,
    name: 'api-access',
    routes: apiAccessRoutes(deps),
    handlers: webhookHandlers(),
    jobs: [createDeliverWebhookJob(deps)],
  });
}

export const apiAccessModule = createApiAccessModule();
