// Errors of the export module: stable codes from `EXPORT_ERROR_CODES` (contracts). The shape of
// every `details` is a schema in the contract and pinned by an integration test.
import type { ExportErrorCode, ExportStatus } from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

const exportError = (
  status: 404 | 409 | 410,
  code: ExportErrorCode,
  message: string,
  details?: Record<string, unknown>,
) => new AppError(status, code, message, details);

export const alreadyRunning = (): AppError =>
  exportError(409, 'EXPORT_ALREADY_RUNNING', 'An export of this kind is running already');

export const notReady = (status: ExportStatus): AppError =>
  exportError(409, 'EXPORT_NOT_READY', 'The archive is not ready', { status });

export const expired = (): AppError =>
  exportError(410, 'EXPORT_EXPIRED', 'The archive is past its retention');

export const alreadyDownloaded = (): AppError =>
  exportError(410, 'EXPORT_ALREADY_DOWNLOADED', 'The archive was fetched already');

/** Unknown, expired, used, or another session's address – deliberately one answer for all. */
export const ticketInvalid = (): AppError =>
  exportError(404, 'EXPORT_TICKET_INVALID', 'The download address is not valid');
