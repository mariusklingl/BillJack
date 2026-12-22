// Errors of the AI module: stable codes from `AI_ERROR_CODES` (contracts). They never carry a key,
// an address or a text of the provider.
import type { AiCapability, AiErrorCode } from '@billjack/contracts';
import { AppError, type NetTargetFailure } from '../../kernel/index.ts';

const aiError = (status: 409 | 422 | 429, code: AiErrorCode, message: string, details?: object) =>
  new AppError(status, code, message, details ? { ...details } : undefined);

export const capabilityDisabled = (capability: AiCapability): AppError =>
  aiError(409, 'AI_CAPABILITY_DISABLED', 'This AI capability is switched off', { capability });

export const keyMissing = (): AppError =>
  aiError(409, 'AI_KEY_MISSING', 'No key for the AI provider is stored');

export const consentRequired = (): AppError =>
  aiError(409, 'AI_CONSENT_REQUIRED', 'Agree to the transfer of data to the AI provider first');

export const limitReached = (limit: number, used: number): AppError =>
  aiError(429, 'AI_LIMIT_REACHED', 'The monthly limit of AI calls is reached', { limit, used });

export const baseUrlRejected = (failure: NetTargetFailure): AppError =>
  aiError(422, 'AI_BASE_URL_REJECTED', 'The address of the AI provider cannot be used', {
    failure,
  });

export const suggestionDecided = (): AppError =>
  aiError(409, 'AI_SUGGESTION_DECIDED', 'The suggestion was decided already');

export const subjectNotEditable = (): AppError =>
  aiError(409, 'AI_SUBJECT_NOT_EDITABLE', 'The record can no longer be changed');

export const fileUnsuitable = (reason: 'file_missing' | 'file_too_large'): AppError =>
  aiError(409, 'AI_FILE_UNSUITABLE', 'The file cannot be read by the AI', { reason });
