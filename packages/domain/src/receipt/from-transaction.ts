// A draft prefilled from a bank line (RCP-09): the direction follows the sign, the other side and
// the day come from the line, one item holds what is still open.
import type { ReceiptDraftContent, Transaction } from '@billjack/contracts';

export function draftFromTransaction(
  transaction: Pick<
    Transaction,
    'amountCents' | 'openCents' | 'bookingDate' | 'counterpartyName' | 'original'
  >,
): ReceiptDraftContent {
  const total = Math.abs(transaction.amountCents);
  // The original amount belongs to the whole line: it is only carried over while nothing of the
  // line is allocated, otherwise it would not match the item.
  const original =
    transaction.original !== null &&
    transaction.original.currency !== 'EUR' &&
    transaction.openCents === total &&
    transaction.original.amountCents > 0
      ? {
          amountCents: transaction.original.amountCents,
          currency: transaction.original.currency,
        }
      : null;
  return {
    direction: transaction.amountCents < 0 ? 'expense' : 'income',
    number: null,
    receiptDate: transaction.bookingDate,
    contactId: null,
    counterpartyName: transaction.counterpartyName,
    serviceDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    dueDate: null,
    isRecurring: false,
    original,
    reverseCharge: 'none',
    paymentMethod: 'bank',
    paidOn: null,
    selfMade: null,
    tags: [],
    notes: null,
    items: [
      {
        categoryId: null,
        amountCents: transaction.openCents > 0 ? transaction.openCents : null,
        description: null,
        privateSharePct: 0,
        details: {},
        statedTax: null,
      },
    ],
  };
}
