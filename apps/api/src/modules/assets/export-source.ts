// What the assets module hands to the export: assets and their depreciation
// bookings, and for the export of one tax year the bookings of the year (with the assets they
// point at) and the register of assets as PDF.
import { schema } from '@billjack/db';
import { defineExportSource, AppError, type Ctx } from '../../kernel/index.ts';
import * as settings from '../settings/public.ts';
import type { AssetsDeps } from './routes.ts';
import { register } from './service.ts';

async function companyName(ctx: Ctx): Promise<string> {
  try {
    return (await settings.getIssuerSnapshot(ctx, ctx.clock.today())).name;
  } catch (error) {
    // Incomplete company data does not stop the register; the PDF goes without a name.
    if (error instanceof AppError && error.code === 'COMPANY_INCOMPLETE') return '';
    throw error;
  }
}

export function createAssetsExportSource(deps: AssetsDeps) {
  return defineExportSource({
    key: 'assets',
    tables: [
      { name: 'fixed_assets', table: schema.fixedAssets },
      // Capitalized payments of the year; the export pulls the asset and its receipt along.
      {
        name: 'fixed_asset_bookings',
        table: schema.fixedAssetBookings,
        year: { column: 'tax_year' },
      },
    ],
    async yearDocuments(ctx, year) {
      const data = await register(ctx, year);
      const bytes = await deps.renderPdf({
        register: data,
        companyName: await companyName(ctx),
        asOf: ctx.clock.now().toISOString(),
      });
      return [{ name: `Anlagenverzeichnis ${String(year)}.pdf`, mime: 'application/pdf', bytes }];
    },
  });
}
