// What other modules may use of the assets module. Reading only.
// The EÜR gets depreciation, residual book values and the payments of assets through the
// non-cash source the module registers itself (`euer-source.ts`); nothing else is offered yet.
import type { AssetListItem } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { listAssets } from './service.ts';

/** The assets made from items of a receipt (for the receipt's detail). */
export function assetsOfReceipt(ctx: Ctx, receiptId: string): Promise<AssetListItem[]> {
  return listAssets(ctx, { status: 'all', receiptId });
}
