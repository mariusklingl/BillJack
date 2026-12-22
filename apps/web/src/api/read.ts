import type { z } from 'zod';
import { ApiError, errorFromResponse } from './error.ts';

/** Reads a JSON answer and checks it against the schema of `packages/contracts`. */
export async function readJson<S extends z.ZodType>(
  response: Response,
  schema: S,
): Promise<z.output<S>> {
  if (!response.ok) throw await errorFromResponse(response);
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    throw new ApiError({ code: 'INVALID_RESPONSE', status: response.status });
  }
  const parsed = schema.safeParse(body);
  // The body is not copied into the error: it may hold personal data.
  if (!parsed.success) throw new ApiError({ code: 'INVALID_RESPONSE', status: response.status });
  return parsed.data;
}

/** For answers without a body (204) – or with one the interface does not use. */
export async function readEmpty(response: Response): Promise<void> {
  if (!response.ok) throw await errorFromResponse(response);
}
