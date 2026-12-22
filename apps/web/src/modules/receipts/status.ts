// Which badge a receipt shows ("overdue" is derived from the due date, never a stored status).
import type { ReceiptStatus } from '@billjack/contracts';
import type { Status } from '../../ui/index.ts';

export function badgeOf(receipt: { status: ReceiptStatus; isOverdue: boolean }): Status {
  if (receipt.isOverdue) return 'overdue';
  switch (receipt.status) {
    case 'draft':
      return 'draft';
    case 'open':
      return 'open';
    case 'partially_paid':
      return 'partiallyPaid';
    case 'paid':
      return 'paid';
    case 'cancelled':
      return 'cancelled';
  }
}
