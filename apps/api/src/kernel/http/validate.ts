// Request validation for module routes: every input is checked with its Zod schema from
// @billjack/contracts (docs/security.md §6). Failures become `400 VALIDATION_FAILED` with
// the field paths – the values themselves are never echoed back.
import type { ValidationTargets } from 'hono';
import { validator } from 'hono/validator';
import type { z } from 'zod';
import { AppError } from '../errors.ts';

export function validationFailed(error: z.ZodError): AppError {
  return new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: error.issues.slice(0, 50).map((issue) => ({
      path: issue.path.map(String).join('.'),
      message: issue.message,
    })),
  });
}

/**
 * Validates one part of the request; the handler reads the result with `c.req.valid(target)`.
 * Put it after `access()`, so unauthenticated callers learn nothing about the schema.
 */
export function validate<Target extends keyof ValidationTargets, Schema extends z.ZodType>(
  target: Target,
  schema: Schema,
) {
  const middleware = validator(target, async (value): Promise<z.output<Schema>> => {
    const result = await schema.safeParseAsync(value);
    if (!result.success) throw validationFailed(result.error);
    return result.data;
  });
  inputDeclarations.set(middleware, { target, schema });
  return middleware;
}

export interface InputDeclaration {
  readonly target: keyof ValidationTargets;
  readonly schema: z.ZodType;
}

/** What each `validate()` middleware checks – read by the OpenAPI document. */
export const inputDeclarations = new WeakMap<object, InputDeclaration>();
