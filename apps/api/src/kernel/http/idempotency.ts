// `Idempotency-Key` for state-changing workspace routes (docs/architecture.md §9):
//   same key, same request     → the stored response again, the handler does not run twice
//   same key, other request    → 409 IDEMPOTENCY_KEY_REUSED
//   same key, still running    → 409 CONFLICT
//   same key, answer was secret → 409 IDEMPOTENCY_SECRET_NOT_REPLAYED (never stored, never repeated)
// The key is reserved in its own short transaction; the response is stored in the handler's
// transaction, so it is remembered exactly when the change was committed. A request that did not
// commit releases its key and may be retried. Keys expire after 24 hours.
import { createHash } from 'node:crypto';
import { schema, type Tx } from '@billjack/db';
import { and, eq, lte, sql } from 'drizzle-orm';
import type { Context } from 'hono';
import { z } from 'zod';
import type { AppEnv, Ctx, WorkspaceJob } from '../contract.ts';
import { AppError, conflict } from '../errors.ts';
import type { KernelRuntime } from '../runtime.ts';

export const IDEMPOTENCY_HEADER = 'Idempotency-Key';
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const KEY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export interface IdempotencyScope {
  readonly workspaceId: string;
  readonly userId: string;
}

type Reservation =
  | { readonly kind: 'reserved' }
  | { readonly kind: 'replay'; readonly status: number; readonly body: unknown };

function invalidKey(): AppError {
  return new AppError(400, 'VALIDATION_FAILED', 'Invalid Idempotency-Key', {
    issues: [{ path: IDEMPOTENCY_HEADER, message: 'Expected 8–128 characters [A-Za-z0-9_.:-]' }],
  });
}

async function inWorkspace<T>(
  runtime: KernelRuntime,
  workspaceId: string,
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return runtime.db.transaction(async (tx) => {
    await tx.execute(sql`select set_config('app.workspace_id', ${workspaceId}, true)`);
    return fn(tx);
  });
}

async function reserve(
  runtime: KernelRuntime,
  scope: IdempotencyScope,
  key: string,
  request: { method: string; path: string; hash: string },
): Promise<Reservation> {
  return inWorkspace(runtime, scope.workspaceId, async (tx) => {
    const now = runtime.now();
    const row = {
      workspaceId: scope.workspaceId,
      key,
      actorId: scope.userId,
      method: request.method,
      path: request.path,
      requestHash: request.hash,
      createdAt: now,
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
    };
    const table = schema.idempotencyKeys;
    const byKey = and(eq(table.workspaceId, scope.workspaceId), eq(table.key, key));
    const inserted = await tx.insert(table).values(row).onConflictDoNothing().returning();
    if (inserted.length > 0) return { kind: 'reserved' };

    const [existing] = await tx.select().from(table).where(byKey).for('update');
    if (!existing || existing.expiresAt <= now) {
      // Expired but not yet cleaned up: the key is free again.
      await tx.delete(table).where(byKey);
      await tx.insert(table).values(row);
      return { kind: 'reserved' };
    }
    if (
      existing.actorId !== scope.userId ||
      existing.method !== request.method ||
      existing.path !== request.path ||
      existing.requestHash !== request.hash
    ) {
      throw conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was used for another request');
    }
    if (existing.responseStatus === null) {
      throw conflict('CONFLICT', 'A request with this Idempotency-Key is still running');
    }
    return { kind: 'replay', status: existing.responseStatus, body: existing.responseBody };
  });
}

async function release(runtime: KernelRuntime, scope: IdempotencyScope, key: string) {
  const table = schema.idempotencyKeys;
  await inWorkspace(runtime, scope.workspaceId, (tx) =>
    tx.delete(table).where(and(eq(table.workspaceId, scope.workspaceId), eq(table.key, key))),
  );
}

/**
 * Wraps the handler run of a workspace route. `run` executes the handler in its unit of work and
 * calls `beforeCommit` inside that transaction; it resolves to whether the unit committed.
 */
export async function withIdempotency(
  c: Context<AppEnv>,
  runtime: KernelRuntime,
  scope: IdempotencyScope,
  key: string,
  run: (beforeCommit: (ctx: Ctx) => Promise<void>) => Promise<boolean>,
  options: { secretResponse?: boolean } = {},
): Promise<void> {
  if (!KEY_PATTERN.test(key)) throw invalidKey();
  const body = new Uint8Array(await c.req.arrayBuffer());
  const hash = createHash('sha256').update(body).digest('hex');
  const reservation = await reserve(runtime, scope, key, {
    method: c.req.method,
    path: c.req.path,
    hash,
  });

  if (reservation.kind === 'replay') {
    if (options.secretResponse) {
      // The answer held a secret and was not kept: say that the request was carried out.
      throw conflict(
        'IDEMPOTENCY_SECRET_NOT_REPLAYED',
        'This request was already carried out; its answer is shown only once',
      );
    }
    c.res = new Response(reservation.body === null ? null : JSON.stringify(reservation.body), {
      status: reservation.status,
      headers: {
        ...(reservation.body === null ? {} : { 'content-type': 'application/json; charset=utf-8' }),
        'Idempotent-Replayed': 'true',
      },
    });
    return;
  }

  let committed = false;
  try {
    committed = await run(async (ctx) => {
      const response = c.res.clone();
      const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
      const text = await response.text();
      // An answer with a one-time secret is remembered as "done", never with its content.
      const responseBody: unknown =
        !options.secretResponse && isJson && text.length > 0 ? JSON.parse(text) : null;
      const table = schema.idempotencyKeys;
      await ctx.db
        .update(table)
        .set({ responseStatus: c.res.status, responseBody })
        .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.key, key)));
    });
  } finally {
    if (!committed) await release(runtime, scope, key);
  }
}

/** Hourly, per workspace: forget keys older than 24 hours. */
export const idempotencyCleanupJob: WorkspaceJob<Record<string, never>> = {
  name: 'kernel.idempotency_cleanup',
  scope: 'workspace',
  schema: z.object({}).strict(),
  cron: '17 * * * *',
  retryLimit: 2,
  handle: async (ctx) => {
    const table = schema.idempotencyKeys;
    await ctx.db
      .delete(table)
      .where(and(eq(table.workspaceId, ctx.workspaceId), lte(table.expiresAt, ctx.clock.now())));
  },
};
