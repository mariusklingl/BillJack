// Bookings without money flow (R-AFA-02): the one place where fixed assets (fixed assets)
// feeds its depreciation, disposals and residual book values into the EÜR. 4.2 creates no
// tables for it; until a source is registered the lines of these positions stay 0.
//
//   // in the manifest file of the assets module:
//   import { registerNonCashSource } from '../reports/public.ts';
//   registerNonCashSource({ name: 'assets.depreciation', bookings: (ctx, period) => … });
import type { Ctx } from '../../kernel/index.ts';

export interface NonCashBooking {
  /** Stable and unique within its source, e.g. the ID of the depreciation booking. */
  readonly id: string;
  /** The day it counts on (a depreciation: its dated booking day, R-AFA-02). */
  readonly recognizedOn: string;
  /** The EÜR position, e.g. `euer.ba.afa_beweglich` or `euer.be.anlagenabgang`. */
  readonly positionKey: string;
  /** − an expense (depreciation, residual book value), + an income (proceeds of a disposal). */
  readonly amountCents: number;
  /** The category shown in the drill-down, if there is one. */
  readonly categoryId: string | null;
}

export interface NonCashSource {
  /** Unique, `<module>.<what>`. */
  readonly name: string;
  /** The bookings recognized between `from` and `to` (inclusive). Reading only. */
  bookings(
    ctx: Ctx,
    period: { readonly from: string; readonly to: string },
  ): Promise<readonly NonCashBooking[]>;
  /**
   * How many records still have bookings of `year` to be made (e.g. depreciation not booked
   * yet). More than 0 blocks closing the year (`depreciation_pending`). Reading only.
   */
  pendingCount?(ctx: Ctx, year: number): Promise<number>;
  /**
   * Invoices that sold a fixed asset (R-EUR-03, R-KU-06): their payments (and those of their
   * corrections) go to `euer.be.anlagenabgang` instead of `euer.be.ku` and do not count to the
   * total turnover. Reading only.
   */
  saleInvoiceIds?(ctx: Ctx): Promise<ReadonlySet<string>>;
}

const SOURCES = new Map<string, NonCashSource>();

/**
 * Registers a source of bookings without money flow. Returns the function that removes it again
 * (for tests). A second source with the same name is refused.
 */
export function registerNonCashSource(source: NonCashSource): () => void {
  if (SOURCES.has(source.name)) throw new Error(`Non-cash source ${source.name} exists already`);
  SOURCES.set(source.name, source);
  return () => {
    SOURCES.delete(source.name);
  };
}

export function nonCashSources(): NonCashSource[] {
  return [...SOURCES.values()];
}

/** What the sources still have to book for a year (sum of `pendingCount`). */
export async function nonCashPending(ctx: Ctx, year: number): Promise<number> {
  let count = 0;
  for (const source of SOURCES.values()) {
    if (source.pendingCount) count += await source.pendingCount(ctx, year);
  }
  return count;
}

/** The invoices that sold a fixed asset, of every source (`saleInvoiceIds`). */
export async function assetSaleInvoiceIds(ctx: Ctx): Promise<Set<string>> {
  const ids = new Set<string>();
  for (const source of SOURCES.values()) {
    if (!source.saleInvoiceIds) continue;
    for (const id of await source.saleInvoiceIds(ctx)) ids.add(id);
  }
  return ids;
}
