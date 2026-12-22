// Errors of the reports module: stable codes from `REPORT_ERROR_CODES` (contracts). The shape of
// every `details` is a schema in the contract and pinned by an integration test.
import type { YearEndCheckCode } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

export const yearNotClosable = (blockers: readonly YearEndCheckCode[]): AppError =>
  new AppError(409, 'REPORT_YEAR_NOT_CLOSABLE', 'The year-end check has open blockers', {
    blockers: [...blockers],
  });

export const yearAlreadyClosed = (taxYear: number): AppError =>
  new AppError(409, 'REPORT_YEAR_ALREADY_CLOSED', 'The year is already closed', { taxYear });

/** A field of the input is wrong in a way the schema alone cannot tell. */
export const invalidField = (path: string, message: string): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', { issues: [{ path, message }] });

export const pdfFailed = (): AppError =>
  new AppError(502, 'REPORT_PDF_FAILED', 'The PDF could not be created');
