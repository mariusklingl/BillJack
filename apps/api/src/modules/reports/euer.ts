// The EÜR of a period (RPT-01 … RPT-03, RPT-11): the parts of the allocations recognized in it
// (allocation `public.ts`, R-EUR-01), turned into bookings with what the calculation needs to
// know about their category and document, calculated by `calculateEuer` of the domain against
// the schema of the year (R-EUR-02). Reading only – a closed year is served from its snapshot.
import {
  euerSnapshotPayloadSchema,
  type Allocation,
  type EuerEntry,
  type EuerEntryView,
  type EuerReport,
  type EuerShare,
  type Invoice,
  type Receipt,
  type ReportPeriod,
  type Transaction,
} from '@billjack/contracts';
import {
  calculateEuer,
  euerSchemaFor,
  giftTotals,
  reportPeriodOf,
  type EuerBooking,
  type EuerSchemaResult,
  type EuerCalculation,
  type EuerCategory,
} from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import * as allocation from '../allocation/public.ts';
import * as banking from '../banking/public.ts';
import * as categories from '../categories/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import * as settings from '../settings/public.ts';
import { assetSaleInvoiceIds, nonCashSources } from './non-cash.ts';
import * as repo from './repo.ts';

/** The schema of a year (R-EUR-02); tests pass one marked as compared with the official form. */
export type SchemaFor = (year: number) => EuerSchemaResult;

export interface PeriodQuery {
  readonly year: number;
  readonly quarter?: number | undefined;
  readonly month?: number | undefined;
}

/** Documents and categories read once per request (queries one after the other). */
export class Lookups {
  readonly #ctx: Ctx;
  readonly #receipts = new Map<string, Receipt | null>();
  readonly #invoices = new Map<string, Invoice | null>();
  readonly #categories = new Map<string, categories.Category | null>();
  readonly #paidBefore = new Map<string, boolean>();

  constructor(ctx: Ctx) {
    this.#ctx = ctx;
  }

  async receipt(id: string): Promise<Receipt | null> {
    if (!this.#receipts.has(id)) this.#receipts.set(id, await receipts.getReceipt(this.#ctx, id));
    return this.#receipts.get(id) ?? null;
  }

  async invoice(id: string): Promise<Invoice | null> {
    if (!this.#invoices.has(id)) this.#invoices.set(id, await invoices.getInvoice(this.#ctx, id));
    return this.#invoices.get(id) ?? null;
  }

  /** Active ones first in one go; archived ones (still on old bookings) one by one. */
  async loadCategories(): Promise<void> {
    if (this.#categories.size > 0) return;
    for (const category of await categories.listCategories(this.#ctx)) {
      this.#categories.set(category.id, category);
    }
  }

  async category(id: string): Promise<categories.Category | null> {
    await this.loadCategories();
    if (!this.#categories.has(id)) {
      this.#categories.set(id, await categories.getCategory(this.#ctx, id));
    }
    return this.#categories.get(id) ?? null;
  }

  knownCategories(): categories.Category[] {
    return [...this.#categories.values()].filter((category) => category !== null);
  }

  /**
   * R-EUR-11: the receipt's expense was paid in an earlier year than `year` – there is no payment
   * (not released) recognized in `year` or later.
   */
  async paidBefore(receiptId: string, year: number): Promise<boolean> {
    const key = `${receiptId}|${String(year)}`;
    const known = this.#paidBefore.get(key);
    if (known !== undefined) return known;
    const payments = (await allocation.listAllocationsFor(this.#ctx, { receiptId })).filter(
      (entry) =>
        entry.kind === 'payment' &&
        entry.reversesAllocationId === null &&
        entry.reversedByAllocationId === null,
    );
    const earlier =
      payments.length > 0 &&
      payments.every((payment) => Number(payment.recognizedOn.slice(0, 4)) < year);
    this.#paidBefore.set(key, earlier);
    return earlier;
  }
}

const yearOf = (day: string): number => Number(day.slice(0, 4));

/** The bookings of a period: every part of the allocations, and the non-cash sources (4.2b). */
export async function bookingsOf(
  ctx: Ctx,
  lookups: Lookups,
  period: { readonly from: string; readonly to: string },
): Promise<EuerBooking[]> {
  const bookings: EuerBooking[] = [];
  const parts = await allocation.listRecognizedParts(ctx, period);
  // R-EUR-03/R-KU-06: payments of an invoice that sold a fixed asset (and of its corrections).
  const saleInvoices = parts.some((part) => part.invoiceId !== null)
    ? await assetSaleInvoiceIds(ctx)
    : new Set<string>();
  const soldAsset = async (invoiceId: string | null): Promise<boolean> => {
    if (invoiceId === null || saleInvoices.size === 0) return false;
    if (saleInvoices.has(invoiceId)) return true;
    const corrected = (await lookups.invoice(invoiceId))?.correction?.invoiceId ?? null;
    return corrected !== null && saleInvoices.has(corrected);
  };
  for (const part of parts) {
    let giftRecipient: string | null = null;
    let refundOfEarlierYear = false;
    if (part.receiptId !== null) {
      const receipt = await lookups.receipt(part.receiptId);
      const item = receipt?.items.find((candidate) => candidate.id === part.receiptItemId);
      giftRecipient = item?.details.recipient ?? null;
      if (part.kind === 'refund') {
        refundOfEarlierYear = await lookups.paidBefore(part.receiptId, yearOf(part.recognizedOn));
      }
    }
    bookings.push({
      bookingId: part.partId,
      allocationId: part.allocationId,
      transactionId: part.transactionId,
      recognizedOn: part.recognizedOn,
      tenDayRule: part.tenDayRule,
      origin: part.origin,
      categoryId: part.categoryId,
      positionKey: null,
      amountCents: part.amountCents,
      privateCents: part.privateCents,
      paidPrivately: part.paidPrivately,
      taxableDomestic: part.taxableDomestic,
      refundOfEarlierYear,
      giftRecipient,
      fixedAssetSale:
        (part.origin === 'invoice' || part.origin === 'correction') &&
        (await soldAsset(part.invoiceId)),
    });
  }
  for (const source of nonCashSources()) {
    for (const entry of await source.bookings(ctx, period)) {
      bookings.push({
        bookingId: `${source.name}:${entry.id}`,
        allocationId: null,
        transactionId: null,
        recognizedOn: entry.recognizedOn,
        tenDayRule: false,
        origin: 'non_cash',
        categoryId: entry.categoryId,
        positionKey: entry.positionKey,
        amountCents: entry.amountCents,
        privateCents: 0,
        paidPrivately: false,
        taxableDomestic: null,
        refundOfEarlierYear: false,
        giftRecipient: null,
      });
    }
  }
  return bookings;
}

export async function categoriesFor(
  lookups: Lookups,
  bookings: readonly EuerBooking[],
): Promise<EuerCategory[]> {
  for (const booking of bookings) {
    if (booking.categoryId !== null) await lookups.category(booking.categoryId);
  }
  return lookups.knownCategories().map((category) => ({
    id: category.id,
    direction: category.direction,
    euerPosition: category.euerPosition,
    euerPositionMemo: category.euerPositionMemo,
  }));
}

export interface LiveEuer {
  readonly report: EuerReport;
  readonly calculation: EuerCalculation;
}

/** Computes the EÜR of a period from the allocations, now. */
export async function computeEuer(
  ctx: Ctx,
  query: PeriodQuery,
  schemaFor: SchemaFor = euerSchemaFor,
): Promise<LiveEuer> {
  const period: ReportPeriod = reportPeriodOf(query);
  const { schema, fallback } = schemaFor(query.year);
  const lookups = new Lookups(ctx);
  await lookups.loadCategories();
  const bookings = await bookingsOf(ctx, lookups, period);
  const categoryList = await categoriesFor(lookups, bookings);
  // R-EUR-10: the gift limit is per year – a quarter or month looks at the whole year.
  let gifts: Map<string, number> | undefined;
  if (period.kind !== 'year') {
    const year = reportPeriodOf({ year: query.year });
    const yearBookings = await bookingsOf(ctx, lookups, year);
    gifts = giftTotals(yearBookings, await categoriesFor(lookups, yearBookings));
  }
  const calculation = calculateEuer({
    schema,
    bookings,
    categories: categoryList,
    ...(gifts ? { giftTotalsByRecipient: gifts } : {}),
  });

  const names = new Map(lookups.knownCategories().map((category) => [category.id, category.name]));
  const named = (shares: readonly EuerShare[]): EuerShare[] =>
    shares.map((share) => ({
      ...share,
      categoryName: share.categoryId === null ? null : (names.get(share.categoryId) ?? null),
    }));

  // R-KU-06: payments of invoices taxable in Germany (refunds on corrections lower it); not the
  // sale of a fixed asset (UStAE 19.2 Abs. 4).
  const totalTurnoverCents = bookings
    .filter(
      (booking) =>
        (booking.origin === 'invoice' || booking.origin === 'correction') &&
        booking.taxableDomestic === true &&
        booking.fixedAssetSale !== true,
    )
    .reduce((sum, booking) => sum + booking.amountCents, 0);
  // Counted in the database – a capped list would understate a long backlog.
  const open = await banking.summarizeOpenTransactions(ctx, { from: period.from, to: period.to });
  const ignoredIncome = await banking.ignoredIncomeSummary(ctx, {
    from: period.from,
    to: period.to,
  });
  const status = await settings.getTaxStatusAt(ctx, period.to);
  const lock = (await allocation.listYearLocks(ctx)).find((entry) => entry.taxYear === query.year);

  return {
    calculation,
    report: {
      taxYear: query.year,
      period,
      schema: {
        taxYear: schema.taxYear,
        verified: schema.verified,
        fallback,
        source: schema.source,
      },
      source: 'live',
      lines: calculation.lines.map((line) => ({ ...line, shares: named(line.shares) })),
      unassigned: { ...calculation.unassigned, shares: named(calculation.unassigned.shares) },
      totals: calculation.totals,
      reconciliation: calculation.reconciliation,
      elster: calculation.elster,
      totalTurnoverCents,
      unallocatedTransactions: open.count,
      ignoredIncome,
      incomeType: status?.incomeType ?? null,
      lock: lock ? { lockedAt: lock.lockedAt } : null,
    },
  };
}

/** The stored state of a closed year, or `null`. */
export async function snapshotPayload(ctx: Ctx, year: number) {
  const row = await repo.findSnapshot(ctx, year);
  return row ? euerSnapshotPayloadSchema.parse(row.payload) : null;
}

const isWholeYear = (query: PeriodQuery): boolean =>
  query.quarter === undefined && query.month === undefined;

/**
 * `GET /reports/euer`: a closed year as it was closed (R-EUR-07), everything else computed now.
 */
export async function euerReport(
  ctx: Ctx,
  query: PeriodQuery,
  schemaFor: SchemaFor = euerSchemaFor,
): Promise<EuerReport> {
  if (isWholeYear(query)) {
    const stored = await snapshotPayload(ctx, query.year);
    if (stored) return stored.report;
  }
  return (await computeEuer(ctx, query, schemaFor)).report;
}

/** The entries of one line (or of "unassigned"), from the snapshot of a closed year or now. */
export async function euerEntries(
  ctx: Ctx,
  query: PeriodQuery & { readonly lineNo?: number | undefined },
  schemaFor: SchemaFor = euerSchemaFor,
): Promise<EuerEntry[]> {
  const wanted = query.lineNo ?? null;
  let entries: readonly EuerEntry[] | null = null;
  if (isWholeYear(query)) entries = (await snapshotPayload(ctx, query.year))?.entries ?? null;
  entries ??= (await computeEuer(ctx, query, schemaFor)).calculation.entries;
  return entries
    .filter((entry) => entry.lineNo === wanted)
    .toSorted((a, b) =>
      a.recognizedOn === b.recognizedOn
        ? a.bookingId.localeCompare(b.bookingId)
        : a.recognizedOn.localeCompare(b.recognizedOn),
    );
}

/** The drill-down view: each entry with its document, counterparty and category name. */
export async function viewEntries(
  ctx: Ctx,
  entries: readonly EuerEntry[],
): Promise<EuerEntryView[]> {
  const lookups = new Lookups(ctx);
  const allocations = new Map<string, Allocation[]>();
  const lines = new Map<string, Transaction | null>();
  const views: EuerEntryView[] = [];
  for (const entry of entries) {
    let document: EuerEntryView['document'] = null;
    let counterpartyName: string | null = null;
    if (entry.allocationId !== null && entry.transactionId !== null) {
      if (!allocations.has(entry.transactionId)) {
        allocations.set(
          entry.transactionId,
          await allocation.listAllocationsFor(ctx, { transactionId: entry.transactionId }),
        );
      }
      const found = allocations.get(entry.transactionId)?.find((a) => a.id === entry.allocationId);
      if (found?.targetType === 'invoice') {
        const invoice = await lookups.invoice(found.targetId);
        if (invoice) {
          document = { type: 'invoice', id: invoice.id, number: invoice.number };
          counterpartyName = invoice.recipient?.name ?? null;
        }
      } else if (found?.targetType === 'receipt') {
        const receipt = await lookups.receipt(found.targetId);
        if (receipt) {
          document = { type: 'receipt', id: receipt.id, number: receipt.number };
          counterpartyName = receipt.counterpartyName;
        }
      }
    }
    if (counterpartyName === null && entry.transactionId !== null) {
      if (!lines.has(entry.transactionId)) {
        lines.set(entry.transactionId, await banking.getTransaction(ctx, entry.transactionId));
      }
      counterpartyName = lines.get(entry.transactionId)?.counterpartyName ?? null;
    }
    const category = entry.categoryId === null ? null : await lookups.category(entry.categoryId);
    views.push({ ...entry, categoryName: category?.name ?? null, document, counterpartyName });
  }
  return views;
}
