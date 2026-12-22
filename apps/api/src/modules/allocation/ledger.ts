// What the allocations add up to: the lists of an owner, the sums for the EÜR,
// the work lists "bank lines without document" and "receipts without payment" (ALC-09) and the
// year locks (R-ZUO-08). Reading only, except locking a year.
import {
  allocationEvents,
  type Allocation,
  type AllocationSumRow,
  type PeriodLock,
  type ReceiptListItem,
  type Transaction,
  type WorklistQuery,
  TEN_DAY_RULE_REASON,
} from '@billjack/contracts';
import { allocateCents } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import { allocationsWithReversals, toAllocation } from './allocate.ts';
import * as repo from './repo.ts';

// ── allocations of an owner ─────────────────────────────────────────────────────────────────

export type AllocationOwner =
  | { readonly transactionId: string }
  | { readonly invoiceId: string }
  | { readonly receiptId: string };

/** All allocations of a bank line, invoice or receipt, counter-entries included, oldest first. */
export async function listAllocationsFor(ctx: Ctx, owner: AllocationOwner): Promise<Allocation[]> {
  return allocationsWithReversals(await repo.allocationsOf(ctx, owner));
}

/** The same, for the route: the owner must exist in this workspace (else 404). */
export async function listAllocationsOfOwner(
  ctx: Ctx,
  owner: AllocationOwner,
): Promise<Allocation[]> {
  const exists =
    'transactionId' in owner
      ? (await banking.getTransaction(ctx, owner.transactionId)) !== null
      : 'invoiceId' in owner
        ? (await invoices.getInvoice(ctx, owner.invoiceId)) !== null
        : (await receipts.getReceipt(ctx, owner.receiptId)) !== null;
  if (!exists) throw notFound('Record');
  return listAllocationsFor(ctx, owner);
}

export async function getAllocation(ctx: Ctx, id: string): Promise<Allocation> {
  const row = await repo.findAllocation(ctx, id);
  if (!row) throw notFound('Allocation');
  const reversal = await repo.findReversalOf(ctx, id);
  return toAllocation(row, reversal?.id ?? null);
}

// ── sums for the EÜR ────────────────────────────────────────────────────────────────────────

type Origin = AllocationSumRow['origin'];

/**
 * One part of an allocation as the EÜR counts it: an invoice or correction
 * payment and a direct booking are one part each; a receipt payment is split on the receipt's
 * items. `sumByCategory` adds up exactly these parts – so the drill-down of the EÜR and its sums
 * can never disagree.
 */
export interface RecognizedPart {
  /** The allocation, plus `:<item position>` for a part of a receipt. Unique per call. */
  readonly partId: string;
  readonly allocationId: string;
  readonly transactionId: string | null;
  readonly kind: 'payment' | 'refund' | 'direct';
  readonly recognizedOn: string;
  /** `recognizedOn` was moved by the ten-day rule (R-EUR-06). */
  readonly tenDayRule: boolean;
  /** A counter-entry releasing `reversesAllocationId` (R-ZUO-06). */
  readonly reversesAllocationId: string | null;
  readonly origin: Origin;
  readonly invoiceId: string | null;
  readonly receiptId: string | null;
  readonly receiptItemId: string | null;
  readonly categoryId: string | null;
  readonly taxableDomestic: boolean | null;
  /** Signed cash flow of the business part. */
  readonly amountCents: number;
  /** Signed cash flow of the private share of a receipt item (R-BEL-10). */
  readonly privateCents: number;
  /** The money ran over the account "Privat bezahlt" (R-BEL-07). */
  readonly paidPrivately: boolean;
}

/**
 * Every part of the allocations recognized between `from` and `to` (R-EUR-01), oldest first.
 * Payments of receipts are split on their items in proportion of the item amounts, the private
 * share of an item apart (R-BEL-10). Write-offs and discounts are left out (R-ZUO-04, R-ZUO-09);
 * counter-entries are parts of their own (negative) and cancel their allocation. Reading only.
 */
export async function listRecognizedParts(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string },
): Promise<RecognizedPart[]> {
  const rows = await repo.allocationsRecognizedBetween(ctx, period.from, period.to);
  // Reading the ledger never writes: the accounts as they are (the EÜR and the overview read this).
  const accounts = await banking.listPaymentAccountsReadOnly(ctx, { includeArchived: true });
  const privateAccounts = new Set(
    accounts.filter((account) => account.kind === 'private').map((account) => account.id),
  );
  const invoiceCache = new Map<string, Awaited<ReturnType<typeof invoices.getInvoice>>>();
  const receiptCache = new Map<string, Awaited<ReturnType<typeof receipts.getReceipt>>>();
  const parts: RecognizedPart[] = [];

  for (const row of rows) {
    if (row.kind !== 'payment' && row.kind !== 'refund' && row.kind !== 'direct') continue;
    const base = {
      allocationId: row.id,
      transactionId: row.transactionId,
      kind: row.kind,
      recognizedOn: row.recognizedOn,
      tenDayRule: row.recognizedReason === TEN_DAY_RULE_REASON,
      reversesAllocationId: row.reversesAllocationId,
      paidPrivately: row.accountId !== null && privateAccounts.has(row.accountId),
    };
    if (row.categoryId !== null) {
      parts.push({
        ...base,
        partId: row.id,
        origin: 'direct',
        invoiceId: null,
        receiptId: null,
        receiptItemId: null,
        categoryId: row.categoryId,
        taxableDomestic: null,
        amountCents: row.amountCents,
        privateCents: 0,
      });
      continue;
    }
    if (row.invoiceId !== null) {
      if (!invoiceCache.has(row.invoiceId)) {
        invoiceCache.set(row.invoiceId, await invoices.getInvoice(ctx, row.invoiceId));
      }
      const invoice = invoiceCache.get(row.invoiceId);
      parts.push({
        ...base,
        partId: row.id,
        origin: row.kind === 'refund' ? 'correction' : 'invoice',
        invoiceId: row.invoiceId,
        receiptId: null,
        receiptItemId: null,
        categoryId: null,
        taxableDomestic: invoice?.taxableDomestic ?? null,
        amountCents: row.amountCents,
        privateCents: 0,
      });
      continue;
    }
    if (row.receiptId === null) continue;
    if (!receiptCache.has(row.receiptId)) {
      receiptCache.set(row.receiptId, await receipts.getReceipt(ctx, row.receiptId));
    }
    const items = (receiptCache.get(row.receiptId)?.items ?? []).filter(
      (item) => item.amountCents !== null && item.amountCents > 0,
    );
    if (items.length === 0) continue;
    const weights = items.map((item) => item.amountCents ?? 0);
    const shares = allocateCents(row.amountCents, weights);
    items.forEach((item, index) => {
      const share = shares[index] ?? 0;
      const amount = item.amountCents ?? 0;
      const [privatePart, businessPart] = allocateCents(share, [
        item.privateCents,
        amount - item.privateCents,
      ]);
      parts.push({
        ...base,
        partId: `${row.id}:${String(item.position)}`,
        origin: 'receipt',
        invoiceId: null,
        receiptId: row.receiptId,
        receiptItemId: item.id,
        categoryId: item.categoryId,
        taxableDomestic: null,
        amountCents: businessPart ?? 0,
        privateCents: privatePart ?? 0,
      });
    });
  }
  return parts;
}

/**
 * What flowed between `from` and `to` (by `recognizedOn`, R-EUR-01), grouped by origin and
 * category – the sum of `listRecognizedParts`. What ran over the account "Privat bezahlt" is
 * reported as `privateAccountCents` (R-BEL-07): + a deposit (paid from private money), − a
 * withdrawal. Write-offs and discounts are left out (R-ZUO-04, R-ZUO-09). Counter-entries cancel
 * their allocation in the same period.
 */
export async function sumByCategory(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string },
): Promise<AllocationSumRow[]> {
  const sums = new Map<string, AllocationSumRow>();
  for (const part of await listRecognizedParts(ctx, period)) {
    const key = `${part.origin}|${part.categoryId ?? ''}|${String(part.taxableDomestic)}`;
    const row = sums.get(key) ?? {
      origin: part.origin,
      categoryId: part.categoryId,
      taxableDomestic: part.taxableDomestic,
      amountCents: 0,
      privateCents: 0,
      privateAccountCents: 0,
    };
    sums.set(key, {
      ...row,
      amountCents: row.amountCents + part.amountCents,
      privateCents: row.privateCents + part.privateCents,
      privateAccountCents:
        row.privateAccountCents +
        (part.paidPrivately ? -(part.amountCents + part.privateCents) : 0),
    });
  }
  return [...sums.values()].filter(
    (row) => row.amountCents !== 0 || row.privateCents !== 0 || row.privateAccountCents !== 0,
  );
}

// ── depreciation ───────────────────────────────────────────────────────

/** A depreciation allocation as the assets module reads it. */
export interface DepreciationEntry {
  readonly allocationId: string;
  readonly categoryId: string;
  /** Signed: − expense; a counter-entry has the opposite sign. */
  readonly amountCents: number;
  readonly recognizedOn: string;
  /** Set on a counter-entry: the depreciation it releases (R-ZUO-06). */
  readonly reversesAllocationId: string | null;
}

/**
 * Every depreciation allocation (R-AFA-02) – of a period by `recognizedOn`, or all – with the
 * counter-entries that release them, oldest first. Reading only.
 */
export async function listDepreciations(
  ctx: Ctx,
  period: { readonly from: string; readonly to: string } | null = null,
): Promise<DepreciationEntry[]> {
  return (await repo.depreciationsBetween(ctx, period)).flatMap((row) =>
    row.categoryId === null
      ? []
      : [
          {
            allocationId: row.id,
            categoryId: row.categoryId,
            amountCents: row.amountCents,
            recognizedOn: row.recognizedOn,
            reversesAllocationId: row.reversesAllocationId,
          },
        ],
  );
}

// ── work lists (ALC-09) ─────────────────────────────────────────────────────────────────────

const within = (day: string | null, query: WorklistQuery): boolean => {
  if (query.from === undefined && query.to === undefined) return true;
  if (day === null) return false;
  return (
    (query.from === undefined || day >= query.from) && (query.to === undefined || day <= query.to)
  );
};

/** Bank lines with something left to allocate, newest first (at most 500). */
export async function unallocatedTransactions(
  ctx: Ctx,
  query: WorklistQuery,
): Promise<Transaction[]> {
  // The period goes to the query: filtering a capped list afterwards would lose old lines.
  return banking.listOpenTransactions(ctx, {
    limit: 500,
    ...(query.from === undefined ? {} : { from: query.from }),
    ...(query.to === undefined ? {} : { to: query.to }),
  });
}

/**
 * How many bank lines are left to allocate and the oldest booking day – counted, not taken from
 * the list above, which stops at 500.
 */
export function unallocatedTransactionSummary(
  ctx: Ctx,
  query: WorklistQuery,
): Promise<{ count: number; oldestBookingDate: string | null }> {
  return banking.summarizeOpenTransactions(ctx, {
    ...(query.from === undefined ? {} : { from: query.from }),
    ...(query.to === undefined ? {} : { to: query.to }),
  });
}

/** Finalized receipts with something left to pay, earliest due first. */
export async function unpaidReceipts(ctx: Ctx, query: WorklistQuery): Promise<ReceiptListItem[]> {
  const open = await receipts.listOpenReceipts(ctx);
  return open.filter((receipt) => within(receipt.receiptDate, query));
}

// ── year locks (R-ZUO-08) ───────────────────────────────────────────────────────────────────

export function isYearLocked(ctx: Ctx, year: number): Promise<boolean> {
  return repo.isYearLocked(ctx, year);
}

/**
 * Locks a tax year: no new allocation and no release with `recognizedOn` in it any more. There is
 * no unlocking. Waits for allocations of the year that are still running; a second call changes
 * nothing.
 */
export async function lockYear(ctx: Ctx, year: number): Promise<void> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new RangeError('year must be between 2000 and 2100');
  }
  if (!(await repo.insertYearLock(ctx, year))) return;
  await ctx.emit(
    allocationEvents.YearLocked,
    { taxYear: year },
    {
      entity: { type: 'workspace', id: ctx.workspaceId },
      summary: `Jahr ${String(year)} abgeschlossen`,
    },
  );
}

export async function listYearLocks(ctx: Ctx): Promise<PeriodLock[]> {
  return (await repo.listYearLocks(ctx)).map((row) => ({
    taxYear: row.taxYear,
    lockedAt: row.lockedAt.toISOString(),
  }));
}
