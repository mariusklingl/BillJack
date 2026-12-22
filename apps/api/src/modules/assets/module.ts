import { renderAssetRegisterPdf } from '@billjack/pdf';
import { defineModule } from '../../kernel/index.ts';
import { registerNonCashSource, registerYearEndHint } from '../reports/public.ts';
import { assetRefundCount, assetsEuerSource } from './euer-source.ts';
import { bookDepreciationJob } from './jobs.ts';
import { assetRoutes, type AssetsDeps } from './routes.ts';
import { createAssetsExportSource } from './export-source.ts';

// Depreciation, residual book values and the payments of assets reach the EÜR through the
// non-cash hook of the reports module (R-AFA-02) – registered once, when the module is loaded.
registerNonCashSource(assetsEuerSource);
// Refunds on the receipt of an asset: a hint of the year-end check (R-AFA-02).
registerYearEndHint({ name: 'assets.refunds', code: 'asset_refunds', count: assetRefundCount });

export const defaultDeps: AssetsDeps = { renderPdf: renderAssetRegisterPdf };

/** The module with its renderer; tests pass one that fails. */
export function createAssetsModule(deps: AssetsDeps = defaultDeps) {
  return defineModule({
    name: 'assets',
    routes: assetRoutes(deps),
    jobs: [bookDepreciationJob],
    exportSources: [createAssetsExportSource(deps)],
  });
}

export const assetsModule = createAssetsModule();
