// The uniform error response (docs/architecture.md §9, `errorResponseSchema`). Known errors
// keep their code; everything else becomes `500 INTERNAL` without any detail – the details go to
// the (masked) log, together with the request ID the client sees.
import { errorResponseSchema, type ErrorResponse } from '@billjack/contracts';
import { AppError, immutable } from '../errors.ts';
import type { Logger } from '../logger.ts';

/** SQLSTATE raised by the immutability triggers (migration 0002_kernel_guards). */
export const SQLSTATE_IMMUTABLE = 'BJ001';
/**
 * A unique index refused a row no module had ruled out – two requests at the same moment, or a
 * value taken in a way the check before did not see. Nothing was written, and
 * trying again can succeed: that is a conflict of the request, not a failure of the server.
 */
export const SQLSTATE_UNIQUE_VIOLATION = '23505';

/** Finds a Postgres SQLSTATE in an error or its causes (drizzle wraps driver errors). */
export function sqlStateOf(error: unknown): string | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (
      'code' in current &&
      typeof current.code === 'string' &&
      /^[0-9A-Z]{5}$/.test(current.code)
    ) {
      return current.code;
    }
    current = current.cause;
  }
  return undefined;
}

/** Maps an error to an `AppError`; `null` when it is unexpected. */
export function knownError(error: unknown): AppError | null {
  if (error instanceof AppError) return error;
  const state = sqlStateOf(error);
  if (state === SQLSTATE_IMMUTABLE) return immutable('This record cannot be changed');
  if (state === SQLSTATE_UNIQUE_VIOLATION) {
    return new AppError(409, 'CONFLICT', 'The record exists already or was changed just now');
  }
  return null;
}

const INTERNAL_MESSAGE = 'Internal server error';

export function errorBody(error: AppError, requestId: string): ErrorResponse {
  return errorResponseSchema.parse({
    error: {
      code: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
      requestId,
    },
  });
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/** Builds the response for any thrown value and logs what needs attention. */
export function errorResponse(error: unknown, requestId: string, logger: Logger): Response {
  const known = knownError(error);
  if (!known || known.status >= 500) {
    logger.error(known ? 'request failed' : 'unhandled error', { requestId, error });
  } else if (!(error instanceof AppError) && known.code === 'CONFLICT') {
    // No module expected it: worth a line, so a recurring one is found.
    logger.warn('unique violation answered as conflict', { requestId, error });
  }
  const internal = new AppError(500, 'INTERNAL', INTERNAL_MESSAGE);
  let body: ErrorResponse;
  let status: number;
  try {
    const chosen = known && known.status >= 400 && known.status <= 599 ? known : internal;
    body = errorBody(chosen, requestId);
    status = chosen.status;
  } catch {
    // An AppError that violates the contract (e.g. a malformed code) is a bug: hide it.
    body = errorBody(internal, requestId);
    status = 500;
  }
  const response = json(body, status);
  const retryAfter = body.error.details?.retryAfterSeconds;
  if (status === 429 && typeof retryAfter === 'number') {
    response.headers.set('Retry-After', String(retryAfter));
  }
  return response;
}
