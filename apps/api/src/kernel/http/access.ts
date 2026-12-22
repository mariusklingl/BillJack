// `access()` – the declaration every route starts with (docs/security.md §4, "default:
// forbidden"). It checks the session, the workspace membership and the permission, and opens the
// unit of work the handler runs in:
//
//   public     – nothing to check
//   session    – valid session with verified second factor, else 401 UNAUTHENTICATED
//   instance   – + instance admin, else 404 (instance routes do not exist for others)
//   workspace  – + active workspace from the session, membership, workspace not locked,
//                role allows the permission – else 403 FORBIDDEN
//   reauth     – + password/second factor checked within 10 minutes, else 401
//                REAUTHENTICATION_REQUIRED
//   token      – only with an API token (MCP endpoint); no unit of work
//
// The workspace comes ONLY from the session, never from the request.
//
// API tokens: a request with an `Authorization` header is a token request and
// is never matched to a session cookie. The token must be valid (else 401 UNAUTHENTICATED), the
// route must declare a `token` scope, the token must hold it AND the role of the token's user must
// allow the route's permission (else 403 FORBIDDEN). Sessions, instance administration and every
// workspace route without `token` refuse tokens. The workspace is the token's own.
import { idSchema, roleAllows, type TokenScope } from '@billjack/contracts';
import { createMiddleware } from 'hono/factory';
import type { Context, MiddlewareHandler, Next } from 'hono';
import { clockFor } from '../clock.ts';
import { bearerTokenOf } from '../auth/tokens/token-format.ts';
import { resolveApiToken } from '../auth/tokens/token-resolver.ts';
import type { AppEnv, Ctx, ResolvedSession, RouteAccess, TokenPrincipal } from '../contract.ts';
import { runInWorkspace, type WorkspaceUnit } from '../ctx/unit-of-work.ts';
import { loadMembership } from '../ctx/workspace-info.ts';
import { AppError, forbidden, notFound } from '../errors.ts';
import { IDEMPOTENCY_HEADER, withIdempotency } from './idempotency.ts';
import { kernelOf, type HttpKernel } from './kernel-binding.ts';
import { enforceRateLimit } from './rate-limit.ts';
import { assertSameOrigin, isStateChanging, isTokenRequest } from './security.ts';

/** How old the last password/second-factor check may be for `reauth` routes. */
export const REAUTH_MAX_AGE_MS = 10 * 60 * 1000;

/** The declaration of every `access()` middleware – read by the registry and by `listRoutes`. */
export const accessDeclarations = new WeakMap<object, RouteAccess>();

export function unauthenticated(): AppError {
  return new AppError(401, 'UNAUTHENTICATED', 'Not signed in');
}

export function reauthenticationRequired(): AppError {
  return new AppError(401, 'REAUTHENTICATION_REQUIRED', 'Confirm your password and second factor');
}

/** Raised inside the unit of work to roll it back after the handler answered with an error. */
// Internal signal to roll the unit back after an error response; never leaves `access()`.
class Rollback extends Error {}

async function authenticate(c: Context<AppEnv>, kernel: HttpKernel): Promise<ResolvedSession> {
  let session: ResolvedSession | null;
  try {
    session = await kernel.sessions.resolve(c.req.raw);
  } catch (error) {
    // The port must not throw for bad cookies; if it does anyway, treat it as signed out.
    kernel.runtime.logger.warn('session resolver failed', { error });
    session = null;
  }
  // A session without the verified second factor may only finish signing in (0.2b routes).
  if (!session?.twoFactorVerified) throw unauthenticated();
  await enforceRateLimit(
    kernel.rateLimiter,
    `session:${session.sessionId}`,
    kernel.rateLimits.session,
  );
  return session;
}

function assertFresh(session: ResolvedSession, now: Date): void {
  if (now.getTime() - session.authenticatedAt.getTime() > REAUTH_MAX_AGE_MS) {
    throw reauthenticationRequired();
  }
}

/**
 * Runs the rest of the chain inside a unit of work. Resolves to `true` when it committed; an
 * error response (thrown or returned) rolls the unit back.
 */
async function runInUnit(
  c: Context<AppEnv>,
  next: Next,
  kernel: HttpKernel,
  unit: WorkspaceUnit,
  beforeCommit?: (ctx: Ctx) => Promise<void>,
): Promise<boolean> {
  try {
    await runInWorkspace(kernel.runtime, unit, async (ctx) => {
      c.set('ctx', ctx);
      await next();
      if (c.error !== undefined || c.res.status >= 400) throw new Rollback();
      await beforeCommit?.(ctx);
    });
    return true;
  } catch (error) {
    if (error instanceof Rollback) return false;
    throw error;
  }
}

async function workspaceAccess(
  c: Context<AppEnv>,
  next: Next,
  kernel: HttpKernel,
  session: ResolvedSession,
  declaration: Extract<RouteAccess, { kind: 'workspace' }>,
): Promise<void> {
  const workspaceId = idSchema.safeParse(session.activeWorkspaceId);
  if (!workspaceId.success) throw forbidden();
  const membership = await loadMembership(kernel.runtime.db, workspaceId.data, session.userId);
  if (!membership || membership.disabled) throw forbidden();
  if (!roleAllows(membership.role, declaration.permission)) throw forbidden();
  if (declaration.reauth) assertFresh(session, kernel.runtime.now());

  const unit: WorkspaceUnit = {
    workspaceId: membership.id,
    actor: { kind: 'user', userId: session.userId, sessionId: session.sessionId },
    role: membership.role,
    requestId: c.get('requestId'),
    clock: clockFor(membership.timezone, kernel.runtime.now),
  };

  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (key !== undefined && isStateChanging(c.req.method)) {
    await withIdempotency(
      c,
      kernel.runtime,
      { workspaceId: membership.id, userId: session.userId },
      key,
      (beforeCommit) => runInUnit(c, next, kernel, unit, beforeCommit),
      { secretResponse: declaration.secretResponse === true },
    );
    return;
  }
  await runInUnit(c, next, kernel, unit);
}

function tokenRefused(message: string): AppError {
  return new AppError(403, 'FORBIDDEN', message);
}

async function authenticateToken(c: Context<AppEnv>, kernel: HttpKernel): Promise<TokenPrincipal> {
  const presented = bearerTokenOf(c.req.header('Authorization'));
  if (presented === null) throw unauthenticated();
  const principal = await resolveApiToken(kernel.runtime, presented);
  if (!principal) throw unauthenticated();
  await enforceRateLimit(kernel.rateLimiter, `token:${principal.tokenId}`, kernel.rateLimits.token);
  return principal;
}

function assertScope(principal: TokenPrincipal, scope: TokenScope): void {
  if (!principal.scopes.includes(scope)) {
    throw tokenRefused(`The API token lacks the scope "${scope}"`);
  }
}

async function tokenAccess(
  c: Context<AppEnv>,
  next: Next,
  kernel: HttpKernel,
  declaration: Exclude<RouteAccess, { kind: 'public' }>,
): Promise<void> {
  const principal = await authenticateToken(c, kernel);
  if (declaration.kind === 'token') {
    assertScope(principal, declaration.scope);
    c.set('token', principal);
    await next();
    return;
  }
  if (declaration.kind !== 'workspace' || declaration.token === undefined) {
    throw tokenRefused('Not reachable with an API token');
  }
  // A token never re-authenticates: routes that need a fresh check are for people only.
  if (declaration.reauth) throw tokenRefused('Not reachable with an API token');
  assertScope(principal, declaration.token);
  if (!roleAllows(principal.role, declaration.permission)) throw forbidden();

  const unit: WorkspaceUnit = {
    workspaceId: principal.workspaceId,
    actor: {
      kind: 'api_token',
      userId: principal.userId,
      tokenId: principal.tokenId,
      scopes: principal.scopes,
    },
    role: principal.role,
    requestId: c.get('requestId'),
    clock: clockFor(principal.timezone, kernel.runtime.now),
  };
  const key = c.req.header(IDEMPOTENCY_HEADER);
  if (key !== undefined && isStateChanging(c.req.method)) {
    await withIdempotency(
      c,
      kernel.runtime,
      { workspaceId: principal.workspaceId, userId: principal.userId },
      key,
      (beforeCommit) => runInUnit(c, next, kernel, unit, beforeCommit),
      { secretResponse: declaration.secretResponse === true },
    );
    return;
  }
  await runInUnit(c, next, kernel, unit);
}

/**
 * Declares who may call a route. Must be the FIRST handler of every module route; the registry
 * refuses to start otherwise.
 *
 * @example routes.post('/:id/finalize', access({ kind: 'workspace', permission: 'write' }), …)
 */
export function access(declaration: RouteAccess): MiddlewareHandler<AppEnv> {
  const frozen: RouteAccess = Object.freeze({ ...declaration });
  const middleware = createMiddleware<AppEnv>(async (c, next) => {
    const kernel = kernelOf(c);
    if (frozen.kind === 'public') {
      // The pipeline skips the Origin check for token requests; public routes keep it.
      if (isTokenRequest(c)) assertSameOrigin(c, kernel.publicOrigin);
      await next();
      return;
    }
    if (isTokenRequest(c)) {
      await tokenAccess(c, next, kernel, frozen);
      return;
    }
    // Token-only routes never accept a session.
    if (frozen.kind === 'token') throw unauthenticated();

    const session = await authenticate(c, kernel);
    switch (frozen.kind) {
      case 'session':
      case 'instance': {
        if (frozen.kind === 'instance') {
          if (!session.isInstanceAdmin) throw notFound('Route');
          if (frozen.reauth) assertFresh(session, kernel.runtime.now());
        }
        c.set('session', {
          requestId: c.get('requestId'),
          userId: session.userId,
          sessionId: session.sessionId,
          isInstanceAdmin: session.isInstanceAdmin,
          clock: { now: kernel.runtime.now },
        });
        await next();
        return;
      }
      case 'workspace':
        await workspaceAccess(c, next, kernel, session, frozen);
        return;
    }
  });
  accessDeclarations.set(middleware, frozen);
  return middleware;
}
