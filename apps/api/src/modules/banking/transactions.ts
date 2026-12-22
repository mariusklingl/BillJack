// Transactions (BNK-04 … BNK-07): the list, the sums, one transaction with its original line,
// manual entries, the note, ignoring and the allocation state (for the allocation). A stored
// transaction never changes except for open amount, state, note and the reason it is ignored
// (R-BANK-05, R-EUR-05).
import {
  bankingEvents,
  CASH_LATE_AFTER_DAYS,
  idSchema,
  TRANSACTION_SORTS,
  type CreateManualTransactionInput,
  type IgnoreTransactionRequest,
  type TransactionIgnoreReason,
  type Transaction,
  type TransactionDetail,
  type TransactionListQuery,
  type TransactionState,
  type TransactionSummary,
} from '@billjack/contracts';
import {
  daysBetween,
  germanDate,
  lowestDailyBalance,
  searchWords,
  transactionSearchText,
} from '@billjack/domain';
import { z } from 'zod';
import { AppError, notFound, type Ctx } from '../../kernel/index.ts';
import { bankError } from './errors.ts';
import * as repo from './repo.ts';

export function toTransaction(row: repo.TransactionRow): Transaction {
  return {
    id: row.id,
    accountId: row.accountId,
    importId: row.importId,
    bookingDate: row.bookingDate,
    valueDate: row.valueDate,
    counterpartyName: row.counterpartyName,
    counterpartyIban: row.counterpartyIban,
    type: row.type,
    reference: row.reference,
    amountCents: row.amountCents,
    original:
      row.originalAmountCents !== null && row.originalCurrency !== null
        ? {
            amountCents: row.originalAmountCents,
            currency: row.originalCurrency,
            exchangeRate: row.exchangeRate,
          }
        : null,
    openCents: row.openCents,
    state: row.state,
    note: row.note,
    ignoreReason: row.ignoreReason,
    ignoreNote: row.ignoreNote,
    lateReason: row.lateReason,
    createdAt: row.createdAt.toISOString(),
  };
}

// ── cursors ─────────────────────────────────────────────────────────────────────────────────

const cursorSchema = z.object({
  s: z.enum(TRANSACTION_SORTS),
  v: z.string().max(30),
  i: idSchema,
});

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function encodeCursor(row: repo.TransactionRow, sort: TransactionListQuery['sort']): string {
  const { value, id } = repo.cursorOf(row, sort);
  return Buffer.from(JSON.stringify({ s: sort, v: value, i: id })).toString('base64url');
}

function decodeCursor(raw: string, sort: TransactionListQuery['sort']): repo.TransactionCursor {
  let parsed: z.infer<typeof cursorSchema>;
  try {
    parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
  } catch {
    throw invalidCursor();
  }
  const pattern = sort.endsWith('amount') ? /^-?\d{1,16}$/ : /^\d{4}-\d{2}-\d{2}$/;
  if (parsed.s !== sort || !pattern.test(parsed.v)) throw invalidCursor();
  return { value: parsed.v, id: parsed.i };
}

// ── list, sums, detail ──────────────────────────────────────────────────────────────────────

type SummaryQuery = Omit<TransactionListQuery, 'cursor' | 'limit' | 'sort'>;

function filterOf(query: SummaryQuery): repo.TransactionFilter {
  return {
    accountId: query.accountId,
    tab: query.tab,
    words: searchWords(query.q ?? ''),
    from: query.from,
    to: query.to,
    direction: query.direction,
    importId: query.importId,
  };
}

/** An account or import in the filter that is not ours is "not found", like anywhere else. */
async function assertFilterTargets(ctx: Ctx, query: SummaryQuery): Promise<void> {
  if (query.accountId && !(await repo.findAccount(ctx, query.accountId))) throw notFound('Account');
  if (query.importId && !(await repo.findImport(ctx, query.importId))) throw notFound('Import');
}

export async function listTransactions(ctx: Ctx, query: TransactionListQuery) {
  await assertFilterTargets(ctx, query);
  const cursor = query.cursor ? decodeCursor(query.cursor, query.sort) : null;
  const rows = await repo.listTransactionRows(
    ctx,
    filterOf(query),
    query.sort,
    cursor,
    query.limit + 1,
  );
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toTransaction),
    ...(rows.length > query.limit && last ? { nextCursor: encodeCursor(last, query.sort) } : {}),
  };
}

export async function transactionSummary(
  ctx: Ctx,
  query: SummaryQuery,
): Promise<TransactionSummary> {
  await assertFilterTargets(ctx, query);
  return repo.summaryRow(ctx, filterOf(query));
}

export async function requireTransaction(ctx: Ctx, id: string): Promise<Transaction> {
  const row = await repo.findTransaction(ctx, id);
  if (!row) throw notFound('Transaction');
  return toTransaction(row);
}

function rawOf(value: unknown): Record<string, string> | null {
  const parsed = z.record(z.string(), z.string()).safeParse(value);
  return parsed.success ? parsed.data : null;
}

export async function transactionDetail(ctx: Ctx, id: string): Promise<TransactionDetail> {
  const row = await repo.findTransaction(ctx, id);
  if (!row) throw notFound('Transaction');
  const source = row.importId ? await repo.findTransactionImport(ctx, row.importId) : null;
  return {
    ...toTransaction(row),
    raw: rawOf(row.raw),
    import: source
      ? { id: source.id, fileName: source.fileName, importedAt: source.importedAt.toISOString() }
      : null,
  };
}

// ── manual entry (BNK-06) ───────────────────────────────────────────────────────────────────

export async function createManualTransaction(
  ctx: Ctx,
  input: CreateManualTransactionInput,
): Promise<Transaction> {
  // The account row is locked: two entries at the same time cannot both pass the cash check.
  const account = await repo.findAccount(ctx, input.accountId, { lock: true });
  if (!account) throw notFound('Account');
  if (account.archivedAt !== null) {
    throw bankError(409, 'BANK_ACCOUNT_ARCHIVED', 'The account is archived');
  }
  const amountCents = input.direction === 'in' ? input.amountCents : -input.amountCents;
  // R-GOBD-08: a cash box is written up day by day. An entry dated back says why – the reason
  // stays with the movement for good. Everything else carries none.
  const daysLate = account.kind === 'cash' ? daysBetween(input.bookingDate, ctx.clock.today()) : 0;
  const isLate = daysLate > CASH_LATE_AFTER_DAYS;
  const lateReason = input.lateReason ?? null;
  if (isLate && lateReason === null) {
    throw bankError(
      422,
      'BANK_CASH_LATE_REASON_REQUIRED',
      'A cash entry dated back needs a reason',
      { days: daysLate, limitDays: CASH_LATE_AFTER_DAYS },
    );
  }
  if (account.kind === 'cash') {
    // R-GOBD-08: never negative – on no day. An entry dated back must not push an earlier day
    // below 0 either, even if today's balance would still be fine.
    const balance = lowestDailyBalance(account.openingBalanceCents, [
      ...(await repo.accountDailySums(ctx, account.id)),
      { date: input.bookingDate, sumCents: amountCents },
    ]);
    if (balance < 0) {
      throw bankError(409, 'BANK_CASH_BALANCE_NEGATIVE', 'The cash box cannot go below 0', {
        balanceCents: balance,
      });
    }
  }
  const id = await repo.insertTransaction(ctx, {
    accountId: account.id,
    importId: null,
    bookingDate: input.bookingDate,
    valueDate: null,
    counterpartyName: input.counterpartyName,
    counterpartyIban: null,
    type: account.kind === 'cash' ? 'cash' : 'other',
    reference: input.reference,
    amountCents,
    originalAmountCents: null,
    originalCurrency: null,
    exchangeRate: null,
    fingerprint: null,
    fingerprintSeq: null,
    raw: null,
    openCents: Math.abs(amountCents),
    state: 'open',
    lateReason: isLate ? lateReason : null,
    note: null,
    searchText: transactionSearchText(input),
  });
  await ctx.emit(
    bankingEvents.TransactionRecorded,
    { transactionId: id, accountId: account.id, bookingDate: input.bookingDate, amountCents },
    {
      entity: { type: 'transaction', id },
      summary: `Bewegung vom ${germanDate(input.bookingDate)} auf „${account.name}“ erfasst`,
    },
  );
  return requireTransaction(ctx, id);
}

// ── note, ignoring, allocation state ────────────────────────────────────────────────────────

async function lockedTransaction(ctx: Ctx, id: string): Promise<repo.TransactionRow> {
  const row = await repo.findTransaction(ctx, id, { lock: true });
  if (!row) throw notFound('Transaction');
  return row;
}

/**
 * `PATCH /transactions/:id` – the note, the only free field. The change is on record with its own
 * event; the text of the note is not copied into event or audit log.
 */
export async function changeNote(ctx: Ctx, id: string, note: string | null): Promise<Transaction> {
  const row = await lockedTransaction(ctx, id);
  if (row.note === note) return toTransaction(row);
  await repo.updateTransaction(ctx, id, { note });
  await ctx.emit(
    bankingEvents.TransactionNoteChanged,
    { transactionId: id, hasNote: note !== null },
    {
      entity: { type: 'transaction', id },
      summary:
        note === null ? 'Notiz an einer Bewegung entfernt' : 'Notiz an einer Bewegung geändert',
    },
  );
  return requireTransaction(ctx, id);
}

async function moveState(
  ctx: Ctx,
  row: repo.TransactionRow,
  state: TransactionState,
  openCents: number,
  summary: string,
  ignore?: { reason: TransactionIgnoreReason | null; note: string | null },
): Promise<Transaction> {
  await repo.updateTransaction(ctx, row.id, {
    state,
    openCents,
    ...(ignore ? { ignoreReason: ignore.reason, ignoreNote: ignore.note } : {}),
  });
  await ctx.emit(
    bankingEvents.TransactionStateChanged,
    { transactionId: row.id, state, openCents },
    {
      entity: { type: 'transaction', id: row.id },
      summary,
      // The reason is a fixed value; its free text is never copied into the audit log.
      diff: {
        state: { from: row.state, to: state },
        ...(ignore ? { ignoreReason: { from: row.ignoreReason, to: ignore.reason } } : {}),
      },
    },
  );
  return requireTransaction(ctx, row.id);
}

/**
 * Leaves a line out of the matching (only without an allocation), with a reason (R-EUR-05): an
 * ignored income is no income in the EÜR, so the reason is asked and the income stays visible.
 * Ignoring an ignored line again changes its reason.
 */
export async function ignoreTransaction(
  ctx: Ctx,
  id: string,
  request: IgnoreTransactionRequest,
): Promise<Transaction> {
  const row = await lockedTransaction(ctx, id);
  const note = request.reason === 'other' ? request.note : null;
  if (row.state === 'ignored') {
    if (row.ignoreReason === request.reason && row.ignoreNote === note) return toTransaction(row);
    return moveState(ctx, row, 'ignored', row.openCents, 'Grund des Ignorierens geändert', {
      reason: request.reason,
      note,
    });
  }
  if (row.state !== 'open') {
    throw bankError(
      409,
      'BANK_TRANSACTION_ALLOCATED',
      'Something is allocated to this transaction',
    );
  }
  return moveState(ctx, row, 'ignored', row.openCents, 'Bewegung ignoriert', {
    reason: request.reason,
    note,
  });
}

export async function unignoreTransaction(ctx: Ctx, id: string): Promise<Transaction> {
  const row = await lockedTransaction(ctx, id);
  if (row.state !== 'ignored') return toTransaction(row);
  return moveState(ctx, row, 'open', row.openCents, 'Bewegung wieder aufgenommen', {
    reason: null,
    note: null,
  });
}

/**
 * For the allocation: what is left to allocate. The state follows from the amount: 0 →
 * `allocated`, everything → `open`, in between → `partial`. Never outside 0 … |amount|.
 *
 * An ignored transaction takes no allocation: `BANK_TRANSACTION_IGNORED` tells the caller to take
 * it back first.
 */
export async function setAllocationState(
  ctx: Ctx,
  transactionId: string,
  openCents: number,
): Promise<Transaction> {
  const row = await lockedTransaction(ctx, transactionId);
  const total = Math.abs(row.amountCents);
  if (!Number.isSafeInteger(openCents) || openCents < 0 || openCents > total) {
    throw new AppError(422, 'VALIDATION_FAILED', 'The open amount is outside the amount', {
      issues: [{ path: 'openCents', message: `Must be between 0 and ${String(total)}` }],
    });
  }
  if (row.state === 'ignored') {
    if (openCents === total) return toTransaction(row);
    throw bankError(
      409,
      'BANK_TRANSACTION_IGNORED',
      'The transaction is ignored; take it back first',
    );
  }
  const state: TransactionState =
    openCents === 0 ? 'allocated' : openCents === total ? 'open' : 'partial';
  if (state === row.state && openCents === row.openCents) return toTransaction(row);
  return moveState(ctx, row, state, openCents, 'Zuordnungsstand einer Bewegung geändert');
}
