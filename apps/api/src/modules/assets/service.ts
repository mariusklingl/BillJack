// Fixed assets (RCP-16, R-AFA-01 … R-AFA-03): made from an item of a finalized expense receipt,
// written off by a schedule of the domain, each year's amount booked as a dated, immutable
// allocation of kind `depreciation` (allocation `public.ts`), a disposal with its residual book
// value. Booking is "bring what is booked in line with the schedule": for every open year up to
// a given one, the difference between planned and booked is booked – so a changed asset is
// corrected by bookings of the difference in open years, and nothing is ever written into a
// locked year (R-ZUO-08). Every action that books locks the asset rows first (`FOR UPDATE`, in
// ID order for batches), so two bookings at the same moment never book twice.
import {
  assetEvents,
  type Asset,
  type AssetListItem,
  type AssetListQuery,
  type AssetPrefill,
  type AssetRegister,
  type AssetRegisterRow,
  type AssetScheduleYear,
  type BookDepreciationResult,
  type CreateAssetRequest,
  type DisposeAssetRequest,
  type Receipt,
  type ReceiptItem,
  type UpdateAssetRequest,
} from '@billjack/contracts';
import {
  classifyAcquisition,
  depreciationSchedule,
  LOW_VALUE_LIMIT_CENTS,
  lowValueCheck,
  suggestedMethod,
  type DepreciationSchedule,
} from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as allocation from '../allocation/public.ts';
import * as categories from '../categories/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import {
  disposed,
  hasBookings,
  invalidField,
  itemNotEligible,
  itemTaken,
  lowValueLimit,
  saleInvoiceInvalid,
  yearLocked,
  type ItemReason,
} from './errors.ts';
import * as repo from './repo.ts';

const yearOf = (day: string): number => Number(day.slice(0, 4));
const basisOf = (row: repo.AssetRow): number => row.costCents - row.privateCents;

/** R-AFA-02/R-AFA-03: the schedule of an asset as it stands (with its disposal, if any). */
export function scheduleOf(row: repo.AssetRow): DepreciationSchedule {
  return depreciationSchedule({
    basisCents: basisOf(row),
    acquiredOn: row.acquiredOn,
    method: row.method,
    usefulLifeMonths: row.usefulLifeMonths,
    disposedOn: row.disposedOn,
  });
}

const plannedOf = (schedule: DepreciationSchedule, year: number): number =>
  schedule.years.find((entry) => entry.taxYear === year)?.amountCents ?? 0;

// ── what is booked ──────────────────────────────────────────────────────────────────────────

/**
 * The booked depreciation of some assets: per asset, year and category (positive = expense,
 * counter-entries of the allocation module included), the years that have links, and the
 * locked years of the workspace.
 */
class DepreciationState {
  readonly #booked = new Map<string, Map<number, Map<string, number>>>();
  readonly #linkYears = new Map<string, Set<number>>();
  readonly #locks: ReadonlySet<number>;

  constructor(
    links: readonly repo.BookingRow[],
    entries: readonly allocation.DepreciationEntry[],
    locks: ReadonlySet<number>,
  ) {
    this.#locks = locks;
    const byId = new Map(entries.map((entry) => [entry.allocationId, entry]));
    const reversals = new Map<string, number>();
    for (const entry of entries) {
      if (entry.reversesAllocationId !== null) {
        reversals.set(entry.reversesAllocationId, entry.amountCents);
      }
    }
    for (const link of links) {
      const entry = byId.get(link.allocationId);
      const years = this.#linkYears.get(link.assetId) ?? new Set<number>();
      years.add(link.taxYear);
      this.#linkYears.set(link.assetId, years);
      if (!entry) continue;
      const net = entry.amountCents + (reversals.get(entry.allocationId) ?? 0);
      this.record(link.assetId, link.taxYear, entry.categoryId, -net);
    }
  }

  record(assetId: string, year: number, categoryId: string, expenseCents: number): void {
    const years = this.#booked.get(assetId) ?? new Map<number, Map<string, number>>();
    const byCategory = years.get(year) ?? new Map<string, number>();
    byCategory.set(categoryId, (byCategory.get(categoryId) ?? 0) + expenseCents);
    years.set(year, byCategory);
    this.#booked.set(assetId, years);
    const linked = this.#linkYears.get(assetId) ?? new Set<number>();
    linked.add(year);
    this.#linkYears.set(assetId, linked);
  }

  locked(year: number): boolean {
    return this.#locks.has(year);
  }

  /** Year → category → booked expense of an asset. */
  bookedOf(assetId: string): ReadonlyMap<number, ReadonlyMap<string, number>> {
    return this.#booked.get(assetId) ?? new Map();
  }

  bookedInYear(assetId: string, year: number): number {
    let sum = 0;
    for (const cents of this.bookedOf(assetId).get(year)?.values() ?? []) sum += cents;
    return sum;
  }

  bookedTotal(assetId: string): number {
    let sum = 0;
    for (const year of this.bookedOf(assetId).keys()) sum += this.bookedInYear(assetId, year);
    return sum;
  }

  linkYears(assetId: string): number[] {
    return [...(this.#linkYears.get(assetId) ?? [])].sort((a, b) => a - b);
  }

  /** A year of the asset still needs a booking: planned ≠ booked on the asset's category. */
  needsBooking(row: repo.AssetRow, schedule: DepreciationSchedule, year: number): boolean {
    const byCategory = this.bookedOf(row.id).get(year);
    for (const [categoryId, cents] of byCategory ?? []) {
      if (categoryId !== row.categoryId && cents !== 0) return true;
    }
    return plannedOf(schedule, year) !== (byCategory?.get(row.categoryId) ?? 0);
  }
}

async function readState(ctx: Ctx, assetIds?: readonly string[]): Promise<DepreciationState> {
  const links = await repo.listBookings(ctx, assetIds);
  const entries = links.length === 0 ? [] : await allocation.listDepreciations(ctx);
  const locks = new Set((await allocation.listYearLocks(ctx)).map((lock) => lock.taxYear));
  return new DepreciationState(links, entries, locks);
}

// ── booking ─────────────────────────────────────────────────────────────────────────────────

interface Booked {
  bookings: number;
  amountCents: number;
}

/** The day a year's depreciation is dated on: 31 December, or the disposal day in its year. */
function bookingDay(row: repo.AssetRow, year: number): string {
  return row.disposedOn !== null && yearOf(row.disposedOn) === year
    ? row.disposedOn
    : `${String(year)}-12-31`;
}

async function bookOne(
  ctx: Ctx,
  row: repo.AssetRow,
  state: DepreciationState,
  year: number,
  categoryId: string,
  expenseCents: number,
  total: Booked,
): Promise<void> {
  const booked = await allocation.bookDepreciation(ctx, {
    categoryId,
    amountCents: -expenseCents,
    recognizedOn: bookingDay(row, year),
  });
  await repo.insertBooking(ctx, { assetId: row.id, allocationId: booked.id, taxYear: year });
  state.record(row.id, year, categoryId, expenseCents);
  total.bookings += 1;
  total.amountCents += expenseCents;
  await ctx.emit(
    assetEvents.DepreciationBooked,
    { assetId: row.id, allocationId: booked.id, taxYear: year, amountCents: expenseCents },
    {
      entity: { type: 'fixed_asset', id: row.id },
      summary: `Abschreibung ${String(year)} gebucht`,
    },
  );
}

/**
 * R-AFA-02: books the difference between schedule and bookings for every open year up to and
 * including `throughYear`. Bookings on another category than the asset's move to it.
 */
async function syncAsset(
  ctx: Ctx,
  row: repo.AssetRow,
  state: DepreciationState,
  throughYear: number,
  total: Booked = { bookings: 0, amountCents: 0 },
): Promise<Booked> {
  const schedule = scheduleOf(row);
  const years = new Set([
    ...schedule.years.map((entry) => entry.taxYear),
    ...state.bookedOf(row.id).keys(),
  ]);
  for (const year of [...years].sort((a, b) => a - b)) {
    if (year > throughYear || state.locked(year)) continue;
    const byCategory = state.bookedOf(row.id).get(year);
    for (const [categoryId, cents] of [...(byCategory ?? new Map<string, number>())]) {
      if (categoryId !== row.categoryId && cents !== 0) {
        await bookOne(ctx, row, state, year, categoryId, -cents, total);
      }
    }
    const delta = plannedOf(schedule, year) - (byCategory?.get(row.categoryId) ?? 0);
    if (delta !== 0) await bookOne(ctx, row, state, year, row.categoryId, delta, total);
  }
  return total;
}

const lastOverYear = (ctx: Ctx): number => yearOf(ctx.clock.today()) - 1;

/**
 * `POST /assets/depreciation/book` – everything due up to and including `year` ("jetzt buchen"
 * at the year-end). Not for a year to come, not for a locked year.
 */
export async function bookDepreciationThrough(
  ctx: Ctx,
  year: number,
): Promise<BookDepreciationResult> {
  if (year > yearOf(ctx.clock.today())) throw invalidField('year', 'The year has not started');
  const rows = await repo.lockAllAssets(ctx);
  const state = await readState(ctx);
  if (state.locked(year)) throw yearLocked(year);
  const total: Booked = { bookings: 0, amountCents: 0 };
  for (const row of rows) await syncAsset(ctx, row, state, year, total);
  return { taxYear: year, ...total };
}

/** The nightly job: books the depreciation of every year that is over (and open). */
export async function bookPastYears(ctx: Ctx): Promise<Booked> {
  const rows = await repo.lockAllAssets(ctx);
  if (rows.length === 0) return { bookings: 0, amountCents: 0 };
  const state = await readState(ctx);
  const total: Booked = { bookings: 0, amountCents: 0 };
  for (const row of rows) await syncAsset(ctx, row, state, lastOverYear(ctx), total);
  return total;
}

/** How many assets still need a booking for `year` (0 for a locked year) – for the year-end. */
export async function pendingCount(ctx: Ctx, year: number): Promise<number> {
  const rows = await repo.listAssets(ctx);
  if (rows.length === 0) return 0;
  const state = await readState(ctx);
  if (state.locked(year)) return 0;
  return rows.filter((row) => state.needsBooking(row, scheduleOf(row), year)).length;
}

// ── views ───────────────────────────────────────────────────────────────────────────────────

class CategoryNames {
  readonly #ctx: Ctx;
  readonly #names = new Map<string, string | null>();

  constructor(ctx: Ctx) {
    this.#ctx = ctx;
  }

  async of(id: string): Promise<string | null> {
    if (!this.#names.has(id)) {
      this.#names.set(id, (await categories.getCategory(this.#ctx, id))?.name ?? null);
    }
    return this.#names.get(id) ?? null;
  }
}

function scheduleView(row: repo.AssetRow, state: DepreciationState): AssetScheduleYear[] {
  const schedule = scheduleOf(row);
  const basis = basisOf(row);
  const years = new Set([
    ...schedule.years.map((entry) => entry.taxYear),
    ...state.bookedOf(row.id).keys(),
  ]);
  let written = 0;
  return [...years]
    .sort((a, b) => a - b)
    .map((year) => {
      const plan = schedule.years.find((entry) => entry.taxYear === year);
      const planned = plan?.amountCents ?? 0;
      const booked = state.bookedInYear(row.id, year);
      written += planned;
      return {
        taxYear: year,
        months: plan?.months ?? 0,
        plannedCents: planned,
        bookedCents: booked,
        pendingCents: planned - booked,
        locked: state.locked(year),
        bookValueEndCents: basis - written,
      };
    });
}

async function listItemOf(
  ctx: Ctx,
  row: repo.AssetRow,
  state: DepreciationState,
  names: CategoryNames,
): Promise<AssetListItem> {
  const booked = state.bookedTotal(row.id);
  const lastOver = lastOverYear(ctx);
  const linkYears = state.linkYears(row.id);
  const acquisitionLocked = state.locked(yearOf(row.acquiredOn));
  let pending = 0;
  for (const entry of scheduleView(row, state)) {
    if (entry.taxYear <= lastOver && !entry.locked) pending += entry.pendingCents;
  }
  return {
    id: row.id,
    receiptId: row.receiptId,
    receiptItemId: row.receiptItemId,
    name: row.name,
    acquiredOn: row.acquiredOn,
    costCents: row.costCents,
    inputTaxCents: row.inputTaxCents,
    privateSharePct: row.privateSharePct,
    privateCents: row.privateCents,
    basisCents: basisOf(row),
    method: row.method,
    usefulLifeMonths: row.usefulLifeMonths,
    categoryId: row.categoryId,
    categoryName: await names.of(row.categoryId),
    note: row.note,
    disposal:
      row.disposedOn === null
        ? null
        : {
            kind: row.disposalKind,
            disposedOn: row.disposedOn,
            proceedsCents: row.disposalProceedsCents ?? 0,
            invoiceId: row.disposalInvoiceId,
            bookValueCents: row.disposalBookValueCents ?? 0,
            note: row.disposalNote,
          },
    bookedCents: booked,
    bookValueCents: row.disposedOn === null ? basisOf(row) - booked : 0,
    pendingCents: pending,
    removable: linkYears.length === 0 && row.disposedOn === null && !acquisitionLocked,
    editable:
      row.disposedOn === null &&
      !acquisitionLocked &&
      linkYears.every((year) => !state.locked(year)),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

async function assetOf(ctx: Ctx, row: repo.AssetRow, state?: DepreciationState): Promise<Asset> {
  const current = state ?? (await readState(ctx, [row.id]));
  const item = await listItemOf(ctx, row, current, new CategoryNames(ctx));
  return { ...item, schedule: scheduleView(row, current) };
}

export async function getAsset(ctx: Ctx, id: string): Promise<Asset> {
  const row = await repo.findAsset(ctx, id);
  if (!row) throw notFound('Asset');
  return assetOf(ctx, row);
}

export async function listAssets(ctx: Ctx, query: AssetListQuery): Promise<AssetListItem[]> {
  const rows = await repo.listAssets(ctx, query);
  const state = await readState(
    ctx,
    rows.map((row) => row.id),
  );
  const names = new CategoryNames(ctx);
  const items: AssetListItem[] = [];
  for (const row of rows) items.push(await listItemOf(ctx, row, state, names));
  return items;
}

// ── creating ───────────────────────────────────────────────────────────────────────────────

/** The receipt and its item, if the item can become an asset (R-AFA-01). */
async function eligibleItem(
  ctx: Ctx,
  receiptId: string,
  receiptItemId: string,
): Promise<{ receipt: Receipt; item: ReceiptItem; amountCents: number }> {
  const receipt = await receipts.getReceipt(ctx, receiptId);
  const item = receipt?.items.find((candidate) => candidate.id === receiptItemId);
  if (!receipt || !item) throw notFound('Receipt item');
  let reason: ItemReason | null = null;
  if (receipt.finalizedAt === null) reason = 'not_finalized';
  else if (receipt.cancelledAt !== null) reason = 'cancelled';
  else if (receipt.direction !== 'expense') reason = 'not_expense';
  else if (item.amountCents === null) reason = 'no_amount';
  if (reason !== null || item.amountCents === null) throw itemNotEligible(reason ?? 'no_amount');
  return { receipt, item, amountCents: item.amountCents };
}

/** Depreciation goes on an expense category of the workspace. */
async function requireExpenseCategory(ctx: Ctx, id: string): Promise<void> {
  const category = await categories.getCategory(ctx, id);
  if (!category || category.direction !== 'expense') {
    throw invalidField('categoryId', 'Expected an expense category of this workspace');
  }
}

/** R-ZUO-08: the first locked year a payment of the receipt is recognized in, if any. */
async function lockedPaymentYear(
  ctx: Ctx,
  receiptId: string,
  state: DepreciationState,
): Promise<number | null> {
  for (const entry of await allocation.listAllocationsFor(ctx, { receiptId })) {
    if (entry.kind === 'payment' && state.locked(yearOf(entry.recognizedOn))) {
      return yearOf(entry.recognizedOn);
    }
  }
  return null;
}

/** The start category a method suggests, if the workspace still has it. */
async function suggestedCategory(ctx: Ctx, gwg: boolean): Promise<string | null> {
  const key = gwg ? 'low_value_assets' : 'depreciation_movable';
  const found = (await categories.listCategories(ctx)).find(
    (category) => category.key === key && category.archivedAt === null,
  );
  return found?.id ?? null;
}

/** `GET /assets/prefill` – what the form for an item starts with. Reading only. */
export async function prefill(
  ctx: Ctx,
  receiptId: string,
  receiptItemId: string,
): Promise<AssetPrefill> {
  const { receipt, item, amountCents } = await eligibleItem(ctx, receiptId, receiptItemId);
  const classification = classifyAcquisition({
    grossCents: amountCents,
    statedTaxCents: item.statedTax?.cents ?? null,
  });
  const method = suggestedMethod(classification);
  return {
    receiptId: receipt.id,
    receiptItemId: item.id,
    name: item.description ?? receipt.counterpartyName,
    acquiredOn: receipt.serviceDate ?? receipt.receiptDate,
    costCents: amountCents,
    inputTaxCents: item.statedTax?.cents ?? null,
    privateSharePct: item.privateSharePct,
    privateCents: item.privateCents,
    classification,
    suggestedMethod: method,
    suggestedCategoryId: await suggestedCategory(ctx, method === 'gwg'),
    assetId: (await repo.findAssetOfItem(ctx, item.id))?.id ?? null,
  };
}

/**
 * R-BEL-08 (R-AFA-01): `gwg` only within 800 € without VAT – checked, not only proposed. Without
 * stated VAT between 800 € and 952 € gross only with the person's confirmation.
 */
function requireLowValueAllowed(
  amounts: { grossCents: number; statedTaxCents: number | null },
  confirmed: boolean,
): void {
  const check = lowValueCheck(amounts);
  if (check === 'allowed' || (check === 'confirm' && confirmed)) return;
  const { netCents, netBasis } = classifyAcquisition(amounts);
  throw lowValueLimit({
    reason: check === 'refused' ? 'above_limit' : 'confirmation_required',
    netCents,
    netBasis,
    limitCents: LOW_VALUE_LIMIT_CENTS,
  });
}

const lifeOf = (request: { method: string; usefulLifeMonths: number | null }): number | null =>
  request.method === 'gwg'
    ? null
    : request.method === 'one_year_digital'
      ? 12
      : request.usefulLifeMonths;

/** `POST /assets` (R-AFA-01): past years are booked at once. */
export async function createAsset(ctx: Ctx, request: CreateAssetRequest): Promise<Asset> {
  const { receipt, item, amountCents } = await eligibleItem(
    ctx,
    request.receiptId,
    request.receiptItemId,
  );
  await repo.lockItem(ctx, item.id);
  const existing = await repo.findAssetOfItem(ctx, item.id);
  if (existing) throw itemTaken(existing.id);
  await requireExpenseCategory(ctx, request.categoryId);
  if (request.method === 'gwg') {
    requireLowValueAllowed(
      { grossCents: amountCents, statedTaxCents: item.statedTax?.cents ?? null },
      request.lowValueConfirmed,
    );
  }
  const state = await readState(ctx, []);
  if (state.locked(yearOf(request.acquiredOn))) throw yearLocked(yearOf(request.acquiredOn));
  const paymentYear = await lockedPaymentYear(ctx, receipt.id, state);
  if (paymentYear !== null) throw yearLocked(paymentYear);

  const row = await repo.insertAsset(ctx, {
    receiptId: receipt.id,
    receiptItemId: item.id,
    costCents: amountCents,
    inputTaxCents: item.statedTax?.cents ?? null,
    privateSharePct: item.privateSharePct,
    privateCents: item.privateCents,
    name: request.name,
    acquiredOn: request.acquiredOn,
    method: request.method,
    usefulLifeMonths: lifeOf(request),
    categoryId: request.categoryId,
    note: request.note,
  });
  await ctx.emit(
    assetEvents.AssetCreated,
    {
      assetId: row.id,
      receiptId: row.receiptId,
      receiptItemId: row.receiptItemId,
      acquiredOn: row.acquiredOn,
      basisCents: basisOf(row),
      method: row.method,
    },
    { entity: { type: 'fixed_asset', id: row.id }, summary: 'Anlagegut angelegt' },
  );
  await syncAsset(ctx, row, state, lastOverYear(ctx));
  return assetOf(ctx, row, state);
}

// ── changing ───────────────────────────────────────────────────────────────────────────────

async function lockAsset(ctx: Ctx, id: string): Promise<repo.AssetRow> {
  const row = await repo.findAsset(ctx, id, { lock: true });
  if (!row) throw notFound('Asset');
  return row;
}

/**
 * `PUT /assets/:id`. Name and note always; day, method, useful life and category while the asset
 * is not disposed and no booking of it lies in a locked year – then the open years are booked
 * anew by the difference.
 */
export async function updateAsset(
  ctx: Ctx,
  id: string,
  request: UpdateAssetRequest,
): Promise<Asset> {
  const row = await lockAsset(ctx, id);
  const life = lifeOf(request);
  const termsChanged =
    request.acquiredOn !== row.acquiredOn ||
    request.method !== row.method ||
    life !== row.usefulLifeMonths ||
    request.categoryId !== row.categoryId;
  const state = await readState(ctx, [row.id]);
  if (termsChanged) {
    if (row.disposedOn !== null) throw disposed();
    const lockedLink = state.linkYears(row.id).find((year) => state.locked(year));
    if (lockedLink !== undefined) throw yearLocked(lockedLink);
    for (const day of [row.acquiredOn, request.acquiredOn]) {
      if (state.locked(yearOf(day))) throw yearLocked(yearOf(day));
    }
    await requireExpenseCategory(ctx, request.categoryId);
    if (request.method === 'gwg' && row.method !== 'gwg') {
      requireLowValueAllowed(
        { grossCents: row.costCents, statedTaxCents: row.inputTaxCents },
        request.lowValueConfirmed,
      );
    }
  }
  const updated = await repo.updateAsset(ctx, row.id, {
    name: request.name,
    note: request.note,
    ...(termsChanged
      ? {
          acquiredOn: request.acquiredOn,
          method: request.method,
          usefulLifeMonths: life,
          categoryId: request.categoryId,
        }
      : {}),
  });
  await ctx.emit(
    assetEvents.AssetUpdated,
    {
      assetId: updated.id,
      acquiredOn: updated.acquiredOn,
      method: updated.method,
      usefulLifeMonths: updated.usefulLifeMonths,
      termsChanged,
    },
    { entity: { type: 'fixed_asset', id: updated.id }, summary: 'Anlagegut geändert' },
  );
  if (termsChanged) {
    const through = Math.max(lastOverYear(ctx), ...state.linkYears(updated.id));
    await syncAsset(ctx, updated, state, through);
  }
  return assetOf(ctx, updated, state);
}

/**
 * R-AFA-03, R-EUR-03: the invoice an asset was sold with – a finalized invoice (not a correction)
 * of the workspace, named by no other disposal, without a payment in a locked year (naming it
 * moves its payments to the line of the disposal; a closed year stays as it was closed).
 */
async function requireSaleInvoice(
  ctx: Ctx,
  invoiceId: string,
  state: DepreciationState,
): Promise<void> {
  const invoice = await invoices.getInvoice(ctx, invoiceId);
  if (
    !invoice ||
    invoice.kind !== 'invoice' ||
    invoice.status === 'draft' ||
    invoice.status === 'cancelled'
  ) {
    throw saleInvoiceInvalid('not_found');
  }
  if (await repo.findAssetSoldWith(ctx, invoiceId)) throw saleInvoiceInvalid('taken');
  for (const entry of await allocation.listAllocationsFor(ctx, { invoiceId })) {
    if (state.locked(yearOf(entry.recognizedOn))) throw yearLocked(yearOf(entry.recognizedOn));
  }
}

/**
 * `POST /assets/:id/dispose` (R-AFA-03): depreciation up to the month of disposal (dated on the
 * disposal day), the residual book value is an expense of that day; bookings of later years are
 * taken back. A withdrawal into private property books its value as income of the disposal day
 * (`euer.be.anlagenabgang`, no money flows); a sale may name its invoice.
 */
export async function disposeAsset(
  ctx: Ctx,
  id: string,
  request: DisposeAssetRequest,
): Promise<Asset> {
  const row = await lockAsset(ctx, id);
  if (row.disposedOn !== null) throw disposed();
  if (request.disposedOn < row.acquiredOn) {
    throw invalidField('disposedOn', 'Expected a day not before the acquisition');
  }
  if (request.disposedOn > ctx.clock.today()) {
    throw invalidField('disposedOn', 'Expected a day not in the future');
  }
  const state = await readState(ctx, [row.id]);
  const disposalYear = yearOf(request.disposedOn);
  if (state.locked(disposalYear)) throw yearLocked(disposalYear);
  const lockedLater = state
    .linkYears(row.id)
    .find((year) => year > disposalYear && state.locked(year));
  if (lockedLater !== undefined) throw yearLocked(lockedLater);
  if (request.invoiceId !== null) await requireSaleInvoice(ctx, request.invoiceId, state);

  const schedule = depreciationSchedule({
    basisCents: basisOf(row),
    acquiredOn: row.acquiredOn,
    method: row.method,
    usefulLifeMonths: row.usefulLifeMonths,
    disposedOn: request.disposedOn,
  });
  const updated = await repo.updateAsset(ctx, row.id, {
    disposedOn: request.disposedOn,
    disposalProceedsCents: request.proceedsCents,
    disposalBookValueCents: schedule.residualCents,
    disposalNote: request.note,
    disposalKind: request.kind,
    disposalInvoiceId: request.invoiceId,
  });
  const through = Math.max(disposalYear, ...state.linkYears(row.id));
  await syncAsset(ctx, updated, state, through);
  await ctx.emit(
    assetEvents.AssetDisposed,
    {
      assetId: updated.id,
      disposedOn: request.disposedOn,
      proceedsCents: request.proceedsCents,
      bookValueCents: schedule.residualCents,
    },
    { entity: { type: 'fixed_asset', id: updated.id }, summary: 'Abgang eines Anlageguts gebucht' },
  );
  return assetOf(ctx, updated, state);
}

/** `DELETE /assets/:id` – only an asset without any booking, not disposed, in open years. */
export async function removeAsset(ctx: Ctx, id: string): Promise<void> {
  const row = await lockAsset(ctx, id);
  if (row.disposedOn !== null) throw disposed();
  const state = await readState(ctx, [row.id]);
  if (state.linkYears(row.id).length > 0) throw hasBookings();
  if (state.locked(yearOf(row.acquiredOn))) throw yearLocked(yearOf(row.acquiredOn));
  const paymentYear = await lockedPaymentYear(ctx, row.receiptId, state);
  if (paymentYear !== null) throw yearLocked(paymentYear);
  await repo.deleteAsset(ctx, row.id);
  await ctx.emit(
    assetEvents.AssetRemoved,
    { assetId: row.id },
    { entity: { type: 'fixed_asset', id: row.id }, summary: 'Anlagegut entfernt' },
  );
}

// ── the register ───────────────────────────────────────────────────────────────────────────

/**
 * `GET /assets/register?year=…` – the register of the year (Anlageverzeichnis, § 4 Abs. 3
 * Satz 5 EStG; Anlage AVEÜR): every asset owned in the year with book value at the start,
 * addition, depreciation, disposal and book value at the end. Values by the schedule; what is
 * not booked yet is shown as pending. Reading only.
 */
export async function register(ctx: Ctx, year: number): Promise<AssetRegister> {
  const start = `${String(year)}-01-01`;
  const end = `${String(year)}-12-31`;
  const rows = (await repo.listAssets(ctx))
    .filter((row) => row.acquiredOn <= end && (row.disposedOn === null || row.disposedOn >= start))
    .sort((a, b) => a.acquiredOn.localeCompare(b.acquiredOn) || a.id.localeCompare(b.id));
  const state = await readState(ctx);
  const names = new CategoryNames(ctx);
  const out: AssetRegisterRow[] = [];
  let pendingAssets = 0;
  let pendingCents = 0;
  for (const row of rows) {
    const schedule = scheduleOf(row);
    const basis = basisOf(row);
    const before = schedule.years
      .filter((entry) => entry.taxYear < year)
      .reduce((sum, entry) => sum + entry.amountCents, 0);
    const acquiredInYear = yearOf(row.acquiredOn) === year;
    const bookValueStart = acquiredInYear ? 0 : basis - before;
    const addition = acquiredInYear ? basis : 0;
    const depreciation = plannedOf(schedule, year);
    const disposedInYear = row.disposedOn !== null && yearOf(row.disposedOn) === year;
    const disposalBookValue = disposedInYear ? (row.disposalBookValueCents ?? 0) : 0;
    const booked = state.bookedInYear(row.id, year);
    if (!state.locked(year) && state.needsBooking(row, schedule, year)) {
      pendingAssets += 1;
      pendingCents += depreciation - booked;
    }
    out.push({
      assetId: row.id,
      name: row.name,
      acquiredOn: row.acquiredOn,
      categoryId: row.categoryId,
      categoryName: await names.of(row.categoryId),
      method: row.method,
      usefulLifeMonths: row.usefulLifeMonths,
      costCents: row.costCents,
      basisCents: basis,
      bookValueStartCents: bookValueStart,
      additionCents: addition,
      depreciationCents: depreciation,
      bookedCents: booked,
      disposedOn: disposedInYear ? row.disposedOn : null,
      disposalBookValueCents: disposalBookValue,
      proceedsCents: disposedInYear ? row.disposalProceedsCents : null,
      bookValueEndCents: bookValueStart + addition - depreciation - disposalBookValue,
    });
  }
  const sum = (pick: (row: AssetRegisterRow) => number) =>
    out.reduce((total, row) => total + pick(row), 0);
  return {
    taxYear: year,
    locked: state.locked(year),
    rows: out,
    totals: {
      bookValueStartCents: sum((row) => row.bookValueStartCents),
      additionCents: sum((row) => row.additionCents),
      depreciationCents: sum((row) => row.depreciationCents),
      disposalBookValueCents: sum((row) => row.disposalBookValueCents),
      bookValueEndCents: sum((row) => row.bookValueEndCents),
    },
    pending: { assetCount: pendingAssets, amountCents: pendingCents },
  };
}
