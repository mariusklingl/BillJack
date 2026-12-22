// Errors of the banking module: stable codes from `BANKING_ERROR_CODES` (contracts).
import type { BankingErrorCode } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

export const bankError = (
  status: 409 | 422,
  code: BankingErrorCode,
  message: string,
  details?: Record<string, unknown>,
): AppError => new AppError(status, code, message, details);

/** A field of the input is wrong in a way the schema alone cannot tell. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });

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
