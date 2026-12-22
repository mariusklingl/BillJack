// What other modules may use from banking (allocation 3.1, receipts 2.3, dashboard).
import { transactionListQuerySchema } from '@billjack/contracts';
import type {
  CreateManualTransactionInput,
  PaymentAccount,
  Transaction,
} from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { listAccounts, listAccountsReadOnly } from './accounts.ts';
import * as repo from './repo.ts';
import {
  createManualTransaction as createManual,
  listTransactions,
  setAllocationState as setState,
  toTransaction,
} from './transactions.ts';

/** The transaction; `null` if unknown in this workspace. */
export async function getTransaction(ctx: Ctx, id: string): Promise<Transaction | null> {
  const row = await repo.findTransaction(ctx, id);
  return row ? toTransaction(row) : null;
}

/**
 * The transaction, locked for the rest of this unit of work (`FOR UPDATE`); `null` if unknown in
 * this workspace. For allocation (3.1): the bank line is locked before its targets, so two
 * allocations of the same line run one after the other and never deadlock.
 */
export async function lockTransaction(ctx: Ctx, id: string): Promise<Transaction | null> {
  const row = await repo.findTransaction(ctx, id, { lock: true });
  return row ? toTransaction(row) : null;
}

export interface OpenTransactionFilter {
  readonly accountId?: string;
  readonly direction?: 'in' | 'out';
  /** Booking days from … to (inclusive) – the year-end check of 4.2 asks for one year. */
  readonly from?: string;
  readonly to?: string;
  /** At most 500; default 200. */
  readonly limit?: number;
}

/** Transactions with something left to allocate (open or partial), newest first. */
export async function listOpenTransactions(
  ctx: Ctx,
  filter: OpenTransactionFilter = {},
): Promise<Transaction[]> {
  const limit = Math.min(Math.max(filter.limit ?? 200, 1), 500);
  const rows = await repo.openTransactionRows(
    ctx,
    { accountId: filter.accountId, direction: filter.direction, from: filter.from, to: filter.to },
    limit,
  );
  return rows.map(toTransaction);
}

/**
 * How many lines are left to allocate and the earliest booking day among them – counted in the
 * database, not from a capped list. `limit` of the filter is ignored.
 */
export function summarizeOpenTransactions(
  ctx: Ctx,
  filter: OpenTransactionFilter = {},
): Promise<{ count: number; oldestBookingDate: string | null }> {
  return repo.openTransactionSummary(ctx, {
    accountId: filter.accountId,
    direction: filter.direction,
    from: filter.from,
    to: filter.to,
  });
}

/**
 * R-EUR-05: the ignored money in of booking days from … to – count and sum. An ignored income is
 * no income in the EÜR, so it stays visible as a warning of its own.
 */
export function ignoredIncomeSummary(
  ctx: Ctx,
  period: { from?: string; to?: string } = {},
): Promise<{ count: number; sumCents: number }> {
  return repo.ignoredTransactionSummary(ctx, {
    direction: 'in',
    from: period.from,
    to: period.to,
  });
}

/** A movement entered by hand, with the same rules as `POST /bank/transactions`. */
export function createManualTransaction(
  ctx: Ctx,
  input: CreateManualTransactionInput,
): Promise<Transaction> {
  return createManual(ctx, input);
}

/**
 * Sets what is left to allocate and derives the state from it: 0 → `allocated`, everything →
 * `open`, in between → `partial`. Never outside 0 … |amount|. Emits the state event.
 */
export function setAllocationState(
  ctx: Ctx,
  transactionId: string,
  openCents: number,
): Promise<Transaction> {
  return setState(ctx, transactionId, openCents);
}

/** The payment accounts (built-in ones created on first use); archived ones only on request. */
export async function listPaymentAccounts(
  ctx: Ctx,
  options: { includeArchived?: boolean } = {},
): Promise<PaymentAccount[]> {
  const { accounts } = await listAccounts(ctx, {
    includeArchived: options.includeArchived ?? false,
  });
  return accounts;
}

/**
 * Transactions in id order after `after`, at most `limit` – for the search index; with `importId`
 * only those of one import. Read only.
 */
export async function listTransactionsForIndex(
  ctx: Ctx,
  options: { importId?: string; after: string | null; limit: number },
): Promise<Transaction[]> {
  const rows = await repo.transactionPage(ctx, {
    ...(options.importId === undefined ? {} : { importId: options.importId }),
    after: options.after,
    limit: Math.min(Math.max(options.limit, 1), 500),
  });
  return rows.map(toTransaction);
}

/** The latest transactions of all accounts by booking day, newest first (overview, DSH-05). Read only. */
export async function listRecentTransactions(ctx: Ctx, limit: number): Promise<Transaction[]> {
  const query = transactionListQuerySchema.parse({
    tab: 'all',
    sort: '-date',
    limit: Math.min(Math.max(limit, 1), 50),
  });
  return (await listTransactions(ctx, query)).items;
}

/**
 * The active payment accounts with their balances, newest state, **without** creating the
 * built-in ones: safe in a read-only request (overview, DSH-05).
 */
export function listPaymentAccountsReadOnly(
  ctx: Ctx,
  options: { includeArchived?: boolean } = {},
): Promise<PaymentAccount[]> {
  return listAccountsReadOnly(ctx, options);
}
