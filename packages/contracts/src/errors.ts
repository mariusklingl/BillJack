import { z } from 'zod';

/**
 * Stable error codes of the API. The interface maps a code to a German message; the
 * `message` of the response is a fallback for logs and developers.
 * Modules add their own codes in their contract file, prefixed with the module
 * (`INVOICE_ALREADY_FINALIZED`).
 */
export const KERNEL_ERROR_CODES = [
  /** 400 – body, query or params do not match the schema; `details.issues` lists fields. */
  'VALIDATION_FAILED',
  /** 401 – no valid session. */
  'UNAUTHENTICATED',
  /** 401 – the action needs a fresh password/second-factor check. */
  'REAUTHENTICATION_REQUIRED',
  /** 403 – signed in, but the role does not allow this. */
  'FORBIDDEN',
  /** 403 – request without a valid origin (CSRF). */
  'ORIGIN_REJECTED',
  /** 404 – unknown ID, or an ID of another workspace (never revealed as 403). */
  'NOT_FOUND',
  /** 409 – the state does not allow the action. */
  'CONFLICT',
  /** 409 – the record is locked against changes (finalized, imported, audit). */
  'IMMUTABLE',
  /** 409 – same Idempotency-Key with a different request. */
  'IDEMPOTENCY_KEY_REUSED',
  'IDEMPOTENCY_SECRET_NOT_REPLAYED',
  /** 413 – upload too large. */
  'PAYLOAD_TOO_LARGE',
  /** 415 – file type not allowed (detected from the content). */
  'UNSUPPORTED_FILE_TYPE',
  /** 422 – a business rule forbids it; `details.rule` names the rule ID (`R-…`). */
  'RULE_VIOLATION',
  /** 429 – too many requests; `details.retryAfterSeconds`. */
  'RATE_LIMITED',
  /** 500 – unexpected; details never leave the server. */
  'INTERNAL',
] as const;

export type KernelErrorCode = (typeof KERNEL_ERROR_CODES)[number];

export const validationIssueSchema = z.object({
  /** Path of the field, e.g. `items.0.unitPriceCents`. */
  path: z.string(),
  message: z.string(),
});

/** Body of every error response (docs/architecture.md §9). */
export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
    message: z.string(),
    details: z
      .object({
        issues: z.array(validationIssueSchema).optional(),
        rule: z.string().optional(),
        retryAfterSeconds: z.number().int().optional(),
      })
      .loose()
      .optional(),
    requestId: z.string(),
  }),
});

export type ErrorResponse = z.infer<typeof errorResponseSchema>;
