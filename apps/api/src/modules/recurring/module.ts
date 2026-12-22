import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type RecurringDeps } from './deps.ts';
import { createRecurringJobs } from './jobs.ts';
import { recurringRoutes } from './routes.ts';
import { recurringAttentionItems } from './work-items.ts';
import { recurringExportSource } from './export-source.ts';

/** The module with its renderer; tests pass one that is fast or fails. */
export function createRecurringModule(deps: RecurringDeps = defaultDeps) {
  const jobs = createRecurringJobs(deps);
  return defineModule({
    exportSources: [recurringExportSource],
    name: 'recurring',
    routes: recurringRoutes(deps),
    jobs: [jobs.schedule, jobs.runTemplate],
    workItems: [recurringAttentionItems],
  });
}

export const recurringModule = createRecurringModule();
