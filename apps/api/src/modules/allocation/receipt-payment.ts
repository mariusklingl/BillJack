// The payment that comes with a finalized receipt: paid in cash or privately (R-BEL-06) the
// receipt gets a bank line on the system account "Barkasse" / "Privat bezahlt" and is settled by
// it; made from a bank line (RCP-09) it is settled by that line. Idempotent: at most one such
// allocation per receipt (unique index, source `receipt_payment`). What cannot be booked is left
// open with a `allocation.receipt_payment_skipped` event – the receipt then shows up in the work
// list "receipts without payment", never as a failed handler.
import { allocationEvents, receiptEvents, type Receipt } from '@billjack/contracts';
import { AppError, type Ctx, type EventHandler } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as categories from '../categories/public.ts';
import * as receipts from '../receipts/public.ts';
import { allocate, assertYearOpen, bookDirect, recognitionFor } from './allocate.ts';
import { fromReceipt } from './documents.ts';
import * as repo from './repo.ts';

type SkipReason =
  | 'cash_balance_negative'
  | 'period_locked'
  | 'nothing_open'
  | 'transaction_not_open'
  | 'direction_mismatch';

async function skip(
  ctx: Ctx,
  receiptId: string,
  reason: SkipReason,
  summary = 'Zahlung eines Belegs nicht automatisch gebucht',
): Promise<void> {
  await ctx.emit(
    allocationEvents.ReceiptPaymentSkipped,
    { receiptId, reason },
    { entity: { type: 'receipt', id: receiptId }, summary },
  );
}

const REASONS: Record<string, SkipReason> = {
  BANK_CASH_BALANCE_NEGATIVE: 'cash_balance_negative',
  ALLOCATION_PERIOD_LOCKED: 'period_locked',
  ALLOCATION_TRANSACTION_NOT_OPEN: 'transaction_not_open',
  ALLOCATION_DIRECTION_MISMATCH: 'direction_mismatch',
  ALLOCATION_TARGET_NOT_OPEN: 'nothing_open',
};

/** An expected refusal becomes a skip; anything else is a real error (the handler retries). */
function reasonOf(error: unknown): SkipReason | null {
  return error instanceof AppError ? (REASONS[error.code] ?? null) : null;
}

/** Was the payment of this receipt already booked automatically (also: booked and released)? */
async function alreadyBooked(ctx: Ctx, receiptId: string): Promise<boolean> {
  const rows = await repo.allocationsOf(ctx, { receiptId });
  return rows.some((row) => row.source === 'receipt_payment');
}

/** R-BEL-06: cash or private – a bank line on the system account, then the allocation. */
async function payFromSystemAccount(ctx: Ctx, receipt: Receipt): Promise<void> {
  const systemKey = receipt.paymentMethod === 'cash' ? 'cash' : 'private';
  const accounts = await banking.listPaymentAccounts(ctx, { includeArchived: false });
  const account = accounts.find((candidate) => candidate.systemKey === systemKey);
  if (!account) throw new Error(`System account ${systemKey} is missing`);
  const bookingDate = receipt.paidOn ?? receipt.receiptDate ?? ctx.clock.today();
  const recognition = recognitionFor(bookingDate, { applyTenDayRule: true }, fromReceipt(receipt));
  await assertYearOpen(ctx, recognition.recognizedOn);

  const line = await banking.createManualTransaction(ctx, {
    accountId: account.id,
    bookingDate,
    direction: receipt.direction === 'income' ? 'in' : 'out',
    amountCents: receipt.openCents,
    counterpartyName: receipt.counterpartyName,
    reference: receipt.number,
    // R-GOBD-08: kept only when the payment day lies back – the receipt is why it comes late.
    lateReason:
      receipt.number === null ? 'Mit dem Beleg erfasst' : `Mit dem Beleg ${receipt.number} erfasst`,
  });
  await allocate(
    ctx,
    {
      transactionId: line.id,
      targets: [{ type: 'receipt', id: receipt.id, amountCents: receipt.openCents }],
      applyTenDayRule: true,
      note: null,
    },
    { source: 'receipt_payment' },
  );
}

/** RCP-09: the receipt was made from a bank line – that line settles it, as far as it reaches. */
async function payFromSourceLine(ctx: Ctx, receipt: Receipt, transactionId: string): Promise<void> {
  const line = await banking.getTransaction(ctx, transactionId);
  if (!line || line.state === 'ignored' || line.openCents === 0) {
    await skip(ctx, receipt.id, 'transaction_not_open');
    return;
  }
  await allocate(
    ctx,
    {
      transactionId,
      targets: [
        {
          type: 'receipt',
          id: receipt.id,
          amountCents: Math.min(line.openCents, receipt.openCents),
        },
      ],
      applyTenDayRule: true,
      note: null,
    },
    { source: 'receipt_payment' },
  );
}

export async function bookReceiptPayment(ctx: Ctx, receiptId: string): Promise<void> {
  const receipt = await receipts.getReceipt(ctx, receiptId);
  if (!receipt || receipt.finalizedAt === null || receipt.cancelledAt !== null) return;
  const fromSystem = receipt.paymentMethod === 'cash' || receipt.paymentMethod === 'private';
  if (!fromSystem && receipt.sourceTransactionId === null) return;
  if (await alreadyBooked(ctx, receipt.id)) return;
  if (receipt.openCents === 0) {
    await skip(ctx, receipt.id, 'nothing_open');
    return;
  }
  try {
    if (fromSystem) await payFromSystemAccount(ctx, receipt);
    else if (receipt.sourceTransactionId !== null) {
      await payFromSourceLine(ctx, receipt, receipt.sourceTransactionId);
    }
  } catch (error) {
    // All checks run before the first write, so a refusal leaves nothing half done.
    const reason = reasonOf(error);
    if (reason === null) throw error;
    await skip(ctx, receipt.id, reason);
  }
}

export const bookPaymentOnFinalize: EventHandler<typeof receiptEvents.ReceiptFinalized> = {
  name: 'allocation.book_receipt_payment',
  event: receiptEvents.ReceiptFinalized,
  handle: async (ctx, event) => {
    await bookReceiptPayment(ctx, event.payload.receiptId);
  },
};

// ── cancelling (R-BEL-03, R-BEL-06) ──────────────────────────────────────────

/** The start category for movements between own accounts: neutral, no EÜR effect. */
const NEUTRAL_KEY = 'internal_transfer';

/**
 * A cancelled receipt whose payment BillJack made itself on "Barkasse" / "Privat bezahlt": that
 * movement never happened as a payment of its own, so it is reversed by a counter-movement – on
 * the same account, on the day of the cancel, with the opposite direction – and both lines are
 * booked on the neutral category "Umbuchung zwischen eigenen Konten". Nothing is deleted or
 * changed; the re-entered receipt books its own payment once. The movement must have been
 * released before the cancel (a receipt with payments cannot be cancelled); a line that is no
 * longer open (allocated elsewhere, ignored) is left alone. The daily cash check and the year
 * locks apply as everywhere: a refusal leaves the line open with a `receipt_payment_skipped`
 * event, so it stays on the work list.
 */
export async function reverseSystemPaymentOfCancelled(ctx: Ctx, receiptId: string): Promise<void> {
  const receipt = await receipts.getReceipt(ctx, receiptId);
  if (!receipt || receipt.cancelledAt === null) return;
  const rows = await repo.allocationsOf(ctx, { receiptId });
  const lineIds = [
    ...new Set(
      rows
        .filter((row) => row.source === 'receipt_payment' && row.reversesAllocationId === null)
        .map((row) => row.transactionId)
        .filter((id): id is string => id !== null),
    ),
  ];
  if (lineIds.length === 0) return;
  const systemAccounts = new Set(
    (await banking.listPaymentAccounts(ctx, { includeArchived: true }))
      .filter((account) => account.systemKey === 'cash' || account.systemKey === 'private')
      .map((account) => account.id),
  );
  const neutral = await categories.getStartCategory(ctx, NEUTRAL_KEY);
  if (!neutral) throw new Error(`Start category ${NEUTRAL_KEY} is missing`);
  const today = ctx.clock.today();

  for (const lineId of lineIds) {
    const line = await banking.getTransaction(ctx, lineId);
    if (!line || !systemAccounts.has(line.accountId)) continue;
    // Only the whole, untouched movement: anything else was decided by a person already.
    if (line.state !== 'open' || line.openCents !== Math.abs(line.amountCents)) continue;
    try {
      await assertYearOpen(ctx, line.bookingDate);
      await assertYearOpen(ctx, today);
      const counter = await banking.createManualTransaction(ctx, {
        accountId: line.accountId,
        bookingDate: today,
        direction: line.amountCents > 0 ? 'out' : 'in',
        amountCents: line.openCents,
        counterpartyName: line.counterpartyName,
        reference: line.reference,
      });
      for (const transactionId of [line.id, counter.id]) {
        await bookDirect(
          ctx,
          {
            transactionId,
            categoryId: neutral.id,
            applyTenDayRule: false,
            note: 'Storno eines Belegs',
          },
          { source: 'receipt_payment' },
        );
      }
    } catch (error) {
      const reason = reasonOf(error);
      if (reason === null) throw error;
      await skip(ctx, receiptId, reason, 'Zahlung eines stornierten Belegs nicht zurückgebucht');
    }
  }
}

export const reversePaymentOnCancel: EventHandler<typeof receiptEvents.ReceiptCancelled> = {
  name: 'allocation.reverse_receipt_payment_on_cancel',
  event: receiptEvents.ReceiptCancelled,
  handle: async (ctx, event) => {
    await reverseSystemPaymentOfCancelled(ctx, event.payload.receiptId);
  },
};
