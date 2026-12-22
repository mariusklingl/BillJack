// Categories module: booking categories with their EÜR position (RCP-06, SET-08). A new
// workspace gets the start categories through its `workspace.created` event.
import { kernelEvents } from '@billjack/contracts';
import { defineModule, type EventHandler } from '../../kernel/index.ts';
import { categoryRoutes } from './routes.ts';
import { ensureStartCategories } from './service.ts';
import { categoriesExportSource } from './export-source.ts';

const seedStartCategories: EventHandler<typeof kernelEvents.WorkspaceCreated> = {
  name: 'categories.seed_start_categories',
  event: kernelEvents.WorkspaceCreated,
  handle: async (ctx) => {
    await ensureStartCategories(ctx);
  },
};

export const categoriesModule = defineModule({
  exportSources: [categoriesExportSource],
  name: 'categories',
  routes: categoryRoutes,
  handlers: [seedStartCategories],
});
