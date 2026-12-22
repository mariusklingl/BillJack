import { defineModule } from '../../kernel/index.ts';
import { defaultDeps, type OffersDeps } from './deps.ts';
import { offerRoutes } from './routes.ts';
import { expiringOfferItems } from './work-items.ts';
import { offersExportSource } from './export-source.ts';

/** The module with its renderer; tests pass one that records or fails. */
export function createOffersModule(deps: OffersDeps = defaultDeps) {
  return defineModule({
    exportSources: [offersExportSource],
    name: 'offers',
    routes: offerRoutes(deps),
    workItems: [expiringOfferItems],
  });
}

export const offersModule = createOffersModule();
