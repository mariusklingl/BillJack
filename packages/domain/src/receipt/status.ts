// Status of a finalized receipt from its amounts – the same rule as for invoices (R-RE-07):
// nothing paid → `open`, open amount 0 → `paid`, in between → `partially_paid`. The overdue
// flag is derived the same way (`isOverdue` of the invoice dates is used for receipts, too).
import type { Cents, ReceiptStatus } from '@billjack/contracts';
import { invoiceStatus } from '../invoice/dates.ts';

export function receiptStatus(input: {
  readonly grossCents: Cents;
  readonly openCents: Cents;
  readonly cancelled: boolean;
}): Exclude<ReceiptStatus, 'draft'> {
  return invoiceStatus(input);
}
