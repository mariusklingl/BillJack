// Errors of the allocation module: stable codes from `ALLOCATION_ERROR_CODES` (contracts). The
// shape of every `details` is a schema in the contract and pinned by an integration test.
import type { AllocationErrorCode } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

export const allocationError = (
  status: 409 | 422,
  code: AllocationErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AppError => new AppError(status, code, message, details);

/** A field of the input is wrong in a way the schema alone cannot tell. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });

export const exceedsTransaction = (openCents: number): AppError =>
  allocationError(409, 'ALLOCATION_EXCEEDS_TRANSACTION', 'More than is open on the bank line', {
    openCents,
  });

export const exceedsDocument = (targetId: string, openCents: number): AppError =>
  allocationError(409, 'ALLOCATION_EXCEEDS_DOCUMENT', 'More than is open on the document', {
    targetId,
    openCents,
  });

export const directionMismatch = (targetId: string): AppError =>
  allocationError(
    422,
    'ALLOCATION_DIRECTION_MISMATCH',
    'The direction of the money does not fit the target',
    { targetId },
  );

export const targetNotOpen = (targetId: string): AppError =>
  allocationError(409, 'ALLOCATION_TARGET_NOT_OPEN', 'The document takes no allocation', {
    targetId,
  });

export const transactionNotOpen = (): AppError =>
  allocationError(
    409,
    'ALLOCATION_TRANSACTION_NOT_OPEN',
    'The bank line is ignored or completely allocated',
  );

export const periodLocked = (taxYear: number): AppError =>
  allocationError(409, 'ALLOCATION_PERIOD_LOCKED', 'The year is locked', { taxYear });

export const alreadyReversed = (): AppError =>
  allocationError(409, 'ALLOCATION_ALREADY_REVERSED', 'The allocation was already released');

export const isReversal = (): AppError =>
  allocationError(409, 'ALLOCATION_IS_REVERSAL', 'A counter-entry cannot be released');

export const directNotAllowed = (): AppError =>
  allocationError(
    422,
    'ALLOCATION_DIRECT_NOT_ALLOWED',
    'The category does not allow direct booking',
  );

export const writeoffLimit = (limitCents: number, restCents: number): AppError =>
  allocationError(422, 'ALLOCATION_WRITEOFF_LIMIT', 'The rest is above the write-off limit', {
    limitCents,
    restCents,
  });

/** R-ZUO-09: a discount only after a payment, and at most `MAX_DISCOUNT_BP` of the gross. */
export const discountNotAllowed = (
  reason: 'no_payment' | 'above_limit',
  limitCents: number,
  restCents: number,
): AppError =>
  allocationError(
    422,
    'ALLOCATION_DISCOUNT_NOT_ALLOWED',
    reason === 'no_payment'
      ? 'A discount needs a payment on the invoice'
      : 'The rest is above the largest discount',
    { reason, limitCents, restCents },
  );

export const refundExceedsPaid = (paidCents: number): AppError =>
  allocationError(
    409,
    'ALLOCATION_REFUND_EXCEEDS_PAID',
    'The refund is larger than what was paid',
    { paidCents },
  );

export const suggestionNotOpen = (): AppError =>
  allocationError(
    409,
    'ALLOCATION_SUGGESTION_NOT_OPEN',
    'The suggestion is decided or belongs to another bank line',
  );

const UNIQUE_VIOLATION = '23505';

const hasCode = (value: unknown, code: string): boolean =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === code;

/** The driver error may sit one level down in the ORM's error. */
export function isUniqueViolation(error: unknown): boolean {
  return (
    hasCode(error, UNIQUE_VIOLATION) ||
    (error instanceof Error && hasCode(error.cause, UNIQUE_VIOLATION))
  );
}
