// Global search (PLT-04) and the activities written from events (PLT-06): the index over
// contacts, products, invoices, corrections, receipts and bank movements, kept by event handlers
// and built again every night and on request.
import { z } from 'zod';
import { defineModule, type WorkspaceJob } from '../../kernel/index.ts';
import { activityRoutes } from './activity-routes.ts';
import { activitiesExportSource } from './export-source.ts';
import { activityHandlers, indexHandlers } from './handlers.ts';
import { rebuildIndex } from './indexer.ts';
import { searchRoutes } from './routes.ts';

/** The safety net: what a lost event left behind is healed every night. */
export const rebuildJob: WorkspaceJob<Record<string, never>> = {
  name: 'search.rebuild_index',
  scope: 'workspace',
  schema: z.record(z.string(), z.never()),
  cron: '45 3 * * *',
  handle: async (ctx) => {
    await rebuildIndex(ctx);
  },
};

export const searchModule = defineModule({
  name: 'search',
  routes: searchRoutes,
  handlers: [...indexHandlers, ...activityHandlers],
  jobs: [rebuildJob],
});

/**
 * The read side of the activities, served at `/api/v1/activities`. The handlers of the search
 * module write them (`recordActivity` of the kernel); listed in `modules/index.ts` next to it.
 */
export const activitiesModule = defineModule({
  name: 'activities',
  routes: activityRoutes,
  exportSources: [activitiesExportSource],
});
