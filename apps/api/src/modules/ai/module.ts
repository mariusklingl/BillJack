// AI module: settings with the provider key, reading receipts, suggestions and
// text drafts. The provider comes from outside (`deps.ts`), so tests use the fake provider.
import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type AiDeps } from './deps.ts';
import { readUploadedReceipt } from './events.ts';
import { createExtractReceiptJob } from './job.ts';
import { aiRoutes } from './routes.ts';
import { aiExportSource } from './export-source.ts';
import { aiSecrets } from './secrets.ts';

export function createAiModule(deps: AiDeps = defaultDeps) {
  return defineModule({
    exportSources: [aiExportSource],
    secrets: aiSecrets,
    name: 'ai',
    routes: aiRoutes(deps),
    handlers: [readUploadedReceipt],
    jobs: [createExtractReceiptJob(deps)],
  });
}

export const aiModule = createAiModule();
