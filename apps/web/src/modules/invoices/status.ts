// Which badge an invoice shows (R-RE-06: "overdue" is derived, never a stored status).
import type { InvoiceStatus } from '@billjack/contracts';
import type { Status } from '../../ui/index.ts';

export function badgeOf(invoice: { status: InvoiceStatus; isOverdue: boolean }): Status {
  if (invoice.isOverdue) return 'overdue';
  switch (invoice.status) {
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
