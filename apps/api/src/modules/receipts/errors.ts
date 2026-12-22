// Errors of the receipts module: stable codes from `RECEIPT_ERROR_CODES` (contracts).
import type { ReceiptCheckFinding, ReceiptErrorCode } from '@billjack/contracts';
import { AppError, immutable } from '../../kernel/index.ts';

const error = (
  status: 409 | 422,
  code: ReceiptErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AppError => new AppError(status, code, message, details);

/** A finalized receipt cannot be changed, its file neither (R-BEL-03). */
export const finalizedError = (): AppError => immutable('The receipt is finalized');

export const staleError = (): AppError =>
  error(409, 'RECEIPT_DRAFT_STALE', 'The draft was changed in the meantime');

export const notFinalizedError = (): AppError =>
  error(409, 'RECEIPT_NOT_FINALIZED', 'The receipt is not finalized');

export const incompleteError = (findings: readonly ReceiptCheckFinding[]): AppError =>
  error(422, 'RECEIPT_INCOMPLETE', 'The receipt is not complete', { findings });

export const openAmountExceeded = (): AppError =>
  error(
    409,
    'RECEIPT_OPEN_AMOUNT_EXCEEDED',
    'The open amount would leave the range of the receipt',
  );

export const hasPayments = (): AppError =>
  error(409, 'RECEIPT_HAS_PAYMENTS', 'Something is paid on the receipt');

export const alreadyCancelled = (): AppError =>
  error(409, 'RECEIPT_ALREADY_CANCELLED', 'The receipt is cancelled');

export const transactionNotOpen = (): AppError =>
  error(409, 'RECEIPT_TRANSACTION_NOT_OPEN', 'The bank line is allocated or ignored');

/** An uploaded XML file is no e-invoice BillJack can read (RCP-13); nothing is stored. */
export const eInvoiceUnreadable = (): AppError =>
  error(422, 'RECEIPT_E_INVOICE_UNREADABLE', 'The XML file is no readable e-invoice');

/** A field of the input is wrong in a way the schema alone cannot tell. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });

export const invalidReference = (path: string): AppError =>
  invalidField(path, 'Unknown in this workspace');
