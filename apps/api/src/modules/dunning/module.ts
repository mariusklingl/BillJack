import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type DunningDeps } from './deps.ts';
import { dunningRoutes } from './routes.ts';
import { dueDunningItems } from './work-items.ts';
import { dunningExportSource } from './export-source.ts';

/** The module with its renderer; tests pass one that records or fails. */
export function createDunningModule(deps: DunningDeps = defaultDeps) {
  return defineModule({
    exportSources: [dunningExportSource],
    name: 'dunning',
    routes: dunningRoutes(deps),
    workItems: [dueDunningItems],
  });
}

export const dunningModule = createDunningModule();
