// The stable errors of the recurring module (`RECURRING_ERROR_CODES` of the contract).
import { AppError, conflict } from '../../kernel/index.ts';

export const staleError = (): AppError =>
  conflict('RECURRING_TEMPLATE_STALE', 'The template was changed in the meantime');

export const endedError = (): AppError =>
  conflict('RECURRING_TEMPLATE_ENDED', 'The template has ended');

export const statusError = (): AppError =>
  conflict('RECURRING_TEMPLATE_STATUS', 'The action does not fit the status of the template');

export const noFurtherDateError = (): AppError =>
  conflict('RECURRING_NO_FURTHER_DATE', 'The schedule has no further date');

export const runNotOpenError = (): AppError =>
  conflict('RECURRING_RUN_NOT_OPEN', 'The run is neither waiting nor failed');

export const runNotDoneError = (): AppError =>
  conflict('RECURRING_RUN_NOT_DONE', 'Only a created run can be acknowledged');

/** 400 with the path of the field, as the kernel's validation answers. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });

/** The code stored at a run: the stable code of an `AppError`, else `INTERNAL` (never a message). */
export function errorCodeOf(error: unknown): string {
  if (error instanceof AppError && /^[A-Z][A-Z0-9_]{0,63}$/.test(error.code)) return error.code;
  return 'INTERNAL';
}
