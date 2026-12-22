// Errors of the delivery module: stable codes from `MAIL_ERROR_CODES` (contracts).
import type { MailErrorCode, MailHostRejectedErrorDetails } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

export const mailError = (status: 409 | 422, code: MailErrorCode, message: string): AppError =>
  new AppError(status, code, message);

export const hostRejected = (details: MailHostRejectedErrorDetails): AppError =>
  new AppError(422, 'MAIL_HOST_REJECTED', 'The mail server cannot be used', { ...details });

/** A field of the input is wrong in a way the schema alone cannot tell. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });
