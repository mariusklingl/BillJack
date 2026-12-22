// The one error type services throw. The kernel turns it into the uniform error response
// (`errorResponseSchema` in @billjack/contracts); anything else becomes `INTERNAL` without
// details. Part of the kernel contract.

export interface AppErrorDetails {
  readonly issues?: readonly { readonly path: string; readonly message: string }[];
  readonly rule?: string;
  readonly retryAfterSeconds?: number;
  readonly [key: string]: unknown;
}

export class AppError extends Error {
  readonly code: string;
  readonly status: number;
  readonly details: AppErrorDetails | undefined;

  constructor(status: number, code: string, message: string, details?: AppErrorDetails) {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Unknown ID – or an ID of another workspace, which must look exactly the same. */
export const notFound = (what = 'Record'): AppError =>
  new AppError(404, 'NOT_FOUND', `${what} not found`);

export const forbidden = (): AppError => new AppError(403, 'FORBIDDEN', 'Not allowed');

/** The state does not allow the action; `code` is the module's stable code. */
export const conflict = (code: string, message: string): AppError =>
  new AppError(409, code, message);

/** The record is finalized, imported or otherwise locked (R-GOBD-01). */
export const immutable = (message: string): AppError => new AppError(409, 'IMMUTABLE', message);

/** A business rule forbids the action; `rule` is its ID from docs/business-rules.md. */
export const ruleViolation = (rule: `R-${string}`, message: string): AppError =>
  new AppError(422, 'RULE_VIOLATION', message, { rule });
