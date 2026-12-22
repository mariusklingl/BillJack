// The only place with database access of the assets module: fixed assets and the links of their
// depreciation allocations. Every query filters by the workspace of the context; row-level
// security is the second line. The guards of migration `assets_guards` protect core fields,
// locked years and the links.
import { schema } from '@billjack/db';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { fixedAssets, fixedAssetBookings } = schema;

export type AssetRow = typeof fixedAssets.$inferSelect;
export type BookingRow = typeof fixedAssetBookings.$inferSelect;
export type AssetValues = Omit<
  typeof fixedAssets.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy'
>;
export type AssetChange = Partial<
  Pick<
    AssetValues,
    | 'name'
    | 'note'
    | 'acquiredOn'
    | 'method'
    | 'usefulLifeMonths'
    | 'categoryId'
    | 'disposedOn'
    | 'disposalProceedsCents'
    | 'disposalBookValueCents'
    | 'disposalNote'
    | 'disposalKind'
    | 'disposalInvoiceId'
  >
>;

const actorId = (ctx: Ctx): string | null => (ctx.actor.kind === 'job' ? null : ctx.actor.userId);

export async function insertAsset(ctx: Ctx, values: AssetValues): Promise<AssetRow> {
  const [row] = await ctx.db
    .insert(fixedAssets)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning();
  if (!row) throw new Error('The asset was not stored');
  return row;
}

export async function findAsset(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<AssetRow | null> {
  const query = ctx.db
    .select()
    .from(fixedAssets)
    .where(and(eq(fixedAssets.workspaceId, ctx.workspaceId), eq(fixedAssets.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** The asset whose disposal names the invoice as its sale invoice, if any. */
export async function findAssetSoldWith(ctx: Ctx, invoiceId: string): Promise<AssetRow | null> {
  const [row] = await ctx.db
    .select()
    .from(fixedAssets)
    .where(
      and(
        eq(fixedAssets.workspaceId, ctx.workspaceId),
        eq(fixedAssets.disposalInvoiceId, invoiceId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function findAssetOfItem(ctx: Ctx, receiptItemId: string): Promise<AssetRow | null> {
  const [row] = await ctx.db
    .select()
    .from(fixedAssets)
    .where(
      and(
        eq(fixedAssets.workspaceId, ctx.workspaceId),
        eq(fixedAssets.receiptItemId, receiptItemId),
      ),
    )
    .limit(1);
  return row ?? null;
}

export interface AssetFilter {
  readonly status?: 'active' | 'disposed' | 'all';
  readonly receiptId?: string | undefined;
}

/** Newest acquisition first. */
export function listAssets(ctx: Ctx, filter: AssetFilter = {}): Promise<AssetRow[]> {
  return ctx.db
    .select()
    .from(fixedAssets)
    .where(
      and(
        eq(fixedAssets.workspaceId, ctx.workspaceId),
        ...(filter.status === 'active' ? [isNull(fixedAssets.disposedOn)] : []),
        ...(filter.status === 'disposed' ? [isNotNull(fixedAssets.disposedOn)] : []),
        ...(filter.receiptId ? [eq(fixedAssets.receiptId, filter.receiptId)] : []),
      ),
    )
    .orderBy(desc(fixedAssets.acquiredOn), desc(fixedAssets.id));
}

/** Every asset of the workspace, locked, in ID order (the lock order of every batch). */
export function lockAllAssets(ctx: Ctx): Promise<AssetRow[]> {
  return ctx.db
    .select()
    .from(fixedAssets)
    .where(eq(fixedAssets.workspaceId, ctx.workspaceId))
    .orderBy(asc(fixedAssets.id))
    .for('update');
}

export async function updateAsset(ctx: Ctx, id: string, change: AssetChange): Promise<AssetRow> {
  const [row] = await ctx.db
    .update(fixedAssets)
    .set(change)
    .where(and(eq(fixedAssets.workspaceId, ctx.workspaceId), eq(fixedAssets.id, id)))
    .returning();
  if (!row) throw new Error('The asset was not updated');
  return row;
}

export async function deleteAsset(ctx: Ctx, id: string): Promise<void> {
  await ctx.db
    .delete(fixedAssets)
    .where(and(eq(fixedAssets.workspaceId, ctx.workspaceId), eq(fixedAssets.id, id)));
}

/**
 * Serializes "make an asset from this item": a second request for the same item waits and then
 * finds the first asset (the unique index is the net below).
 */
export async function lockItem(ctx: Ctx, receiptItemId: string): Promise<void> {
  await ctx.db.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`billjack.asset_item:${receiptItemId}`}, 0))`,
  );
}

// ── links of depreciation allocations ─────────────────────────────────────────────────────

export async function insertBooking(
  ctx: Ctx,
  values: { assetId: string; allocationId: string; taxYear: number },
): Promise<void> {
  await ctx.db.insert(fixedAssetBookings).values({ ...values, workspaceId: ctx.workspaceId });
}

/** The links of some assets (all of the workspace without `assetIds`). */
export function listBookings(ctx: Ctx, assetIds?: readonly string[]): Promise<BookingRow[]> {
  if (assetIds !== undefined && assetIds.length === 0) return Promise.resolve([]);
  return ctx.db
    .select()
    .from(fixedAssetBookings)
    .where(
      and(
        eq(fixedAssetBookings.workspaceId, ctx.workspaceId),
        ...(assetIds ? [inArray(fixedAssetBookings.assetId, [...assetIds])] : []),
      ),
    )
    .orderBy(asc(fixedAssetBookings.createdAt), asc(fixedAssetBookings.id));
}
