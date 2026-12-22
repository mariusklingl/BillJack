// The request pipeline every request passes, in this order:
//   request ID + kernel binding → security headers + access log (on the way out)
//   → body limit → Origin check (state-changing methods without an API token) → rate limit per IP
//   → route.
// Errors anywhere become the uniform error response.
import { randomUUID } from 'node:crypto';
import { MAX_UPLOAD_BYTES } from '@billjack/contracts';
import { Hono, type Context, type MiddlewareHandler, type Next } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { matchedRoutes } from 'hono/route';
import type { AppEnv } from '../contract.ts';
import { AppError, notFound } from '../errors.ts';
import { errorResponse } from './error-response.ts';
import { bindKernel, kernelOf, type HttpKernel } from './kernel-binding.ts';
import { enforceRateLimit } from './rate-limit.ts';
import { applySecurityHeaders, assertSameOrigin, isTokenRequest } from './security.ts';

export const API_BASE_PATH = '/api/v1';

/** JSON bodies; uploads (multipart) get the upload limit plus room for the form framing. */
export const JSON_BODY_LIMIT_BYTES = 1024 * 1024;
export const UPLOAD_BODY_LIMIT_BYTES = MAX_UPLOAD_BYTES + 64 * 1024;

/** Middleware of the pipeline itself – `listRoutes` and the start-up check skip them. */
export const kernelMiddleware = new WeakSet<object>();

function pipelineStep(handler: MiddlewareHandler<AppEnv>): MiddlewareHandler<AppEnv> {
  kernelMiddleware.add(handler);
  return handler;
}

function requestIdOf(c: Context<AppEnv>): string {
  return c.get('requestId') ?? 'unknown';
}

const tooLarge = (): never => {
  throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body too large');
};

/** Creates the HTTP application with the kernel pipeline; routes are added under `/api/v1`. */
export function createKernelApp(kernel: HttpKernel) {
  const logger = kernel.runtime.logger.child({ component: 'http' });
  const root = new Hono<AppEnv>();

  root.use(
    '*',
    pipelineStep(async (c, next) => {
      bindKernel(c, kernel);
      const requestId = randomUUID();
      c.set('requestId', requestId);
      const started = performance.now();
      await next();
      c.res = applySecurityHeaders(c.res, kernel.production);
      c.res.headers.set('X-Request-Id', requestId);
      // The route pattern, never the concrete path: paths may carry tokens (invitations).
      logger.info('request', {
        requestId,
        method: c.req.method,
        route: matchedRoutes(c).at(-1)?.path ?? null,
        status: c.res.status,
        durationMs: Math.round(performance.now() - started),
      });
    }),
  );

  const jsonLimit = bodyLimit({ maxSize: JSON_BODY_LIMIT_BYTES, onError: tooLarge });
  const uploadLimit = bodyLimit({ maxSize: UPLOAD_BODY_LIMIT_BYTES, onError: tooLarge });
  root.use(
    '*',
    pipelineStep((c, next: Next) => {
      const multipart = (c.req.header('Content-Type') ?? '').startsWith('multipart/form-data');
      return (multipart ? uploadLimit : jsonLimit)(c, next);
    }),
  );

  root.use(
    '*',
    pipelineStep(async (c, next) => {
      // A token request carries no cookie the browser adds on its own, so there is nothing to
      // forge across sites; `access()` never reads the session of a token request.
      if (!isTokenRequest(c)) assertSameOrigin(c, kernel.publicOrigin);
      await next();
    }),
  );

  root.use(
    '*',
    pipelineStep(async (c, next) => {
      const { rateLimiter, rateLimits, clientIp } = kernelOf(c);
      await enforceRateLimit(rateLimiter, `ip:${clientIp(c)}`, rateLimits.ip);
      await next();
    }),
  );

  root.onError((error, c) => errorResponse(error, requestIdOf(c), logger));
  root.notFound((c) => errorResponse(notFound('Route'), requestIdOf(c), logger));

  return root.basePath(API_BASE_PATH);
}
