import { defineModule, type WorkItemSource } from '../../kernel/index.ts';
import { dashboardRoutes } from './routes.ts';

/**
 * The overview module. `sources` are the worklist sources of the other modules
 * (`workItemSources(modules)` in `modules/index.ts`): the dashboard imports none of them.
 */
export function createDashboardModule(sources: readonly WorkItemSource[] = []) {
  return defineModule({ name: 'dashboard', routes: dashboardRoutes(sources) });
}
