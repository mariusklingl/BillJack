// Errors of the api-access module: stable codes from `API_ACCESS_ERROR_CODES` (contracts).
import type {
  ApiAccessErrorCode,
  ApiTokenScopeErrorDetails,
  WebhookTargetErrorDetails,
} from '@billjack/contracts';
import { AppError } from '../../kernel/index.ts';

export const apiAccessError = (status: 409, code: ApiAccessErrorCode, message: string): AppError =>
  new AppError(status, code, message);

export const scopeNotAllowed = (details: ApiTokenScopeErrorDetails): AppError =>
  new AppError(422, 'API_TOKEN_SCOPE_NOT_ALLOWED', 'Your role does not allow these scopes', {
    ...details,
  });

export const targetRejected = (details: WebhookTargetErrorDetails): AppError =>
  new AppError(422, 'WEBHOOK_TARGET_REJECTED', 'The webhook target cannot be used', {
    ...details,
  });

/** The cursor of a list is not one this module handed out. */
export const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Unknown cursor' }],
  });
