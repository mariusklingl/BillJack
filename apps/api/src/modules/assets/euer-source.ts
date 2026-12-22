// How fixed assets reach the EÜR (R-AFA-02, R-AFA-03), through the non-cash hook of the reports
// module. Three kinds of bookings, each recognized on its own day:
//
// - the depreciation allocations (`depreciation`, dated 31 December or the disposal day) → the
//   EÜR position of their category, e.g. `euer.ba.afa_beweglich`;
// - the residual book value of a disposal → `euer.ba.restbuchwert` on the disposal day (the
//   proceeds of a sale arrive as money on a category with `euer.be.anlagenabgang`, like any
//   income, or as payments of the sale invoice the disposal names – those the reports module
//   moves to `euer.be.anlagenabgang` and leaves out of the total turnover, `saleInvoiceIds`);
// - the value of a withdrawal into private property → `euer.be.anlagenabgang` on the disposal
//   day: no money flows, the value is income all the same (R-AFA-03, line "Veräußerung oder
//   Entnahme von Anlagevermögen");
// - the payment of an asset's receipt item is not an expense of its own: each payment part of
//   the item (allocation `listRecognizedParts`) gets a counter-booking on the same category and
//   day, so the line keeps only the depreciation. The private share of the item stays what it
//   was (an Entnahme), and a payment from private money stays an Einlage.
//
// All of it is read from immutable records (allocations, disposals written once), so the
// bookings of a locked year never change; the guards refuse to create or remove an asset while a
// payment of its receipt lies in a locked year.
import type { Ctx } from '../../kernel/index.ts';
import * as allocation from '../allocation/public.ts';
import * as categories from '../categories/public.ts';
import type { NonCashBooking, NonCashSource } from '../reports/public.ts';
import * as repo from './repo.ts';
import { pendingCount } from './service.ts';

/** The EÜR position of the residual book value at a disposal (R-AFA-03). */
export const RESIDUAL_BOOK_VALUE_POSITION = 'euer.ba.restbuchwert';
/** The EÜR position of proceeds and withdrawal value of a disposal (R-AFA-03, R-EUR-03). */
export const DISPOSAL_POSITION = 'euer.be.anlagenabgang';

async function bookings(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string },
): Promise<NonCashBooking[]> {
  const assets = await repo.listAssets(ctx);
  if (assets.length === 0) return [];
  const cache = new Map<string, categories.Category | null>();
  const category = async (id: string) => {
    if (!cache.has(id)) cache.set(id, await categories.getCategory(ctx, id));
    return cache.get(id) ?? null;
  };
  const out: NonCashBooking[] = [];

  for (const entry of await allocation.listDepreciations(ctx, period)) {
    const position = (await category(entry.categoryId))?.euerPosition ?? null;
    if (position === null) continue;
    out.push({
      id: entry.allocationId,
      recognizedOn: entry.recognizedOn,
      positionKey: position,
      amountCents: entry.amountCents,
      categoryId: entry.categoryId,
    });
  }

  for (const asset of assets) {
    if (asset.disposedOn === null || asset.disposedOn < period.from) continue;
    if (asset.disposedOn > period.to) continue;
    if (asset.disposalBookValueCents) {
      out.push({
        id: `disposal:${asset.id}`,
        recognizedOn: asset.disposedOn,
        positionKey: RESIDUAL_BOOK_VALUE_POSITION,
        amountCents: -asset.disposalBookValueCents,
        categoryId: null,
      });
    }
    if (asset.disposalKind === 'withdrawal' && asset.disposalProceedsCents) {
      out.push({
        id: `withdrawal:${asset.id}`,
        recognizedOn: asset.disposedOn,
        positionKey: DISPOSAL_POSITION,
        amountCents: asset.disposalProceedsCents,
        categoryId: null,
      });
    }
  }

  const items = new Set(assets.map((asset) => asset.receiptItemId));
  for (const part of await allocation.listRecognizedParts(ctx, period)) {
    if (part.kind !== 'payment' || part.receiptItemId === null || part.categoryId === null) {
      continue;
    }
    if (!items.has(part.receiptItemId) || part.amountCents === 0) continue;
    const found = await category(part.categoryId);
    if (found?.direction !== 'expense' || found.euerPosition === null) continue;
    out.push({
      id: `capitalized:${part.partId}`,
      recognizedOn: part.recognizedOn,
      positionKey: found.euerPosition,
      amountCents: -part.amountCents,
      categoryId: part.categoryId,
    });
  }
  return out;
}

/**
 * Refunds recognized in `year` on the receipt item of a capitalized asset (R-AFA-02):
 * BillJack does not lower the acquisition cost and the depreciation – the refund lowers the
 * category of the same year or is income of a later one (R-EUR-11). The year-end check names
 * them as a hint so the treatment is clarified.
 */
export async function assetRefundCount(ctx: Ctx, year: number): Promise<number> {
  const items = new Set((await repo.listAssets(ctx)).map((asset) => asset.receiptItemId));
  if (items.size === 0) return 0;
  const period = { from: `${String(year)}-01-01`, to: `${String(year)}-12-31` };
  const refunds = new Set<string>();
  for (const part of await allocation.listRecognizedParts(ctx, period)) {
    if (part.kind !== 'refund' || part.receiptItemId === null) continue;
    if (items.has(part.receiptItemId)) refunds.add(part.receiptItemId);
  }
  return refunds.size;
}

/** The invoices assets were sold with (R-EUR-03, R-KU-06). */
export async function saleInvoiceIds(ctx: Ctx): Promise<ReadonlySet<string>> {
  const ids = new Set<string>();
  for (const asset of await repo.listAssets(ctx)) {
    if (asset.disposalInvoiceId !== null) ids.add(asset.disposalInvoiceId);
  }
  return ids;
}

export const assetsEuerSource: NonCashSource = {
  name: 'assets.depreciation',
  bookings,
  pendingCount,
  saleInvoiceIds,
};
