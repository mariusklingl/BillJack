// Settings module: company profile, tax status, number ranges and the change log (the settings),
// text templates, letterhead and units (the settings; the members screen only uses kernel routes).
import { defineModule } from '../../kernel/index.ts';
import { changesRoutes } from './changes/routes.ts';
import { companyRoutes } from './company/routes.ts';
import { seedDefaultsHandler } from './defaults/handlers.ts';
import { layoutRoutes } from './layout/routes.ts';
import { numberingRoutes } from './numbering/routes.ts';
import { taxStatusRoutes } from './tax-status/routes.ts';
import { textTemplatesRoutes } from './text-templates/routes.ts';
import { unitsRoutes } from './units/routes.ts';
import { settingsExportSource } from './export-source.ts';

// The chain starts from an area's own router: `new Hono<AppEnv>().route(…)` loses the route
// types for the typed client (`AppType`).
const routes = companyRoutes
  .route('/', taxStatusRoutes)
  .route('/', numberingRoutes)
  .route('/', textTemplatesRoutes)
  .route('/', layoutRoutes)
  .route('/', unitsRoutes)
  .route('/', changesRoutes);

export const settingsModule = defineModule({
  exportSources: [settingsExportSource],
  name: 'settings',
  routes,
  handlers: [seedDefaultsHandler],
});
