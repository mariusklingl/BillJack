// Due date, status, overdue and retention of an invoice (R-RE-06, R-RE-07, R-GOBD-04).
// Business days are `YYYY-MM-DD`; "today" always comes from the caller.
import type { Cents, InvoiceStatus } from '@billjack/contracts';

function parts(date: string): [number, number, number] {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return [year, month, day];
}

/** `2027-06-14` + 14 → `2027-06-28` (R-RE-06). */
export function addDays(date: string, days: number): string {
  const [year, month, day] = parts(date);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** Invoice date + payment term; `null` while one of them is missing (R-RE-06). */
export function dueDate(invoiceDate: string | null, paymentTermDays: number | null): string | null {
  if (invoiceDate === null || paymentTermDays === null) return null;
  return addDays(invoiceDate, paymentTermDays);
}

/**
 * The status of a finalized invoice from its amounts (R-RE-07): nothing paid → `open`, the open
 * amount reached 0 → `paid`, in between → `partially_paid`. A cancelled invoice stays cancelled.
 */
export function invoiceStatus(input: {
  readonly grossCents: Cents;
  readonly openCents: Cents;
  readonly cancelled: boolean;
}): Exclude<InvoiceStatus, 'draft'> {
  if (input.cancelled) return 'cancelled';
  if (input.openCents === 0) return 'paid';
  if (input.openCents === input.grossCents) return 'open';
  return 'partially_paid';
}

/** Derived, never stored (R-RE-06): an open amount is left and the due date has passed. */
export function isOverdue(input: {
  readonly openCents: Cents;
  readonly dueDate: string | null;
  readonly today: string;
}): boolean {
  return input.openCents > 0 && input.dueDate !== null && input.dueDate < input.today;
}

/** R-GOBD-04: invoices are kept 8 years from the end of the year they were finalized in. */
export function retainUntil(finalizedOn: string): string {
  const [year] = parts(finalizedOn);
  return `${String(year + 8)}-12-31`;
}

/** `2027-06-01` → `01.06.2027` */
export function germanDate(date: string): string {
  const [year, month, day] = date.split('-');
  return `${day ?? ''}.${month ?? ''}.${year ?? ''}`;
}
