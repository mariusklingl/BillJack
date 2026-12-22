import { errorResponseSchema, type KernelErrorCode } from '@billjack/contracts';

/** Codes the API sends: the kernel's stable list plus codes of the sign-in flow and of modules. */
export type ApiErrorCode = KernelErrorCode | (string & {});

/** Status of an error that never reached the server (offline, DNS, aborted). */
export const NETWORK_STATUS = 0;

export type ApiIssue = { readonly path: string; readonly message: string };

/**
 * Every failed call of the API client ends in this error – never a raw `Response` and never a
 * message built from the response body. The interface maps `code` to a German text.
 */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;
  /** Wait time of a 429 or of the sign-in brake, in whole seconds. */
  readonly retryAfterSeconds: number | undefined;
  readonly requestId: string | undefined;
  /** Field problems of `VALIDATION_FAILED` (`details.issues`). */
  readonly issues: readonly ApiIssue[];
  /**
   * Whatever else the server put into `details` (the findings of a refused finalize, the header
   * of a refused import …). The shape depends on the code: parse it with a schema before use.
   */
  readonly details: Readonly<Record<string, unknown>>;

  constructor(init: {
    code: ApiErrorCode;
    status: number;
    message?: string;
    retryAfterSeconds?: number | undefined;
    requestId?: string | undefined;
    issues?: readonly ApiIssue[] | undefined;
    details?: Readonly<Record<string, unknown>> | undefined;
  }) {
    super(init.message ?? init.code);
    this.name = 'ApiError';
    this.code = init.code;
    this.status = init.status;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.requestId = init.requestId;
    this.issues = init.issues ?? [];
    this.details = init.details ?? {};
  }

  get isNetworkError(): boolean {
    return this.status === NETWORK_STATUS;
  }
}

export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

function secondsFromHeader(value: string | null): number | undefined {
  if (value === null) return undefined;
  const seconds = Number.parseInt(value, 10);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds : undefined;
}

/** Builds the error of a failed response. Reads the body at most once (pass a clone if needed). */
export async function errorFromResponse(response: Response): Promise<ApiError> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    body = undefined;
  }
  const parsed = errorResponseSchema.safeParse(body);
  const headerWait = secondsFromHeader(response.headers.get('Retry-After'));
  if (!parsed.success) {
    return new ApiError({
      code: response.status >= 500 ? 'INTERNAL' : 'UNKNOWN',
      status: response.status,
      retryAfterSeconds: headerWait,
    });
  }
  const { code, message, details, requestId } = parsed.data.error;
  return new ApiError({
    code,
    status: response.status,
    // The server's message is a fallback for developers; the interface shows its own texts.
    message,
    retryAfterSeconds: details?.retryAfterSeconds ?? headerWait,
    requestId,
    issues: details?.issues,
    details,
  });
}

/** An error for a call that failed before an answer arrived. */
export function networkError(): ApiError {
  return new ApiError({ code: 'NETWORK_ERROR', status: NETWORK_STATUS });
}
