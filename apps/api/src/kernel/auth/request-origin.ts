// Carries the origin of the current request (request ID, client address, user agent) into the
// callbacks and database hooks of better-auth, which are called without our Hono context.
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Context } from 'hono';
import type { AppEnv } from '../contract.ts';
import { kernelOf } from '../http/kernel-binding.ts';
import type { RequestOrigin } from '../security-events/security-events.ts';

const storage = new AsyncLocalStorage<RequestOrigin>();

export const UNKNOWN_ORIGIN: RequestOrigin = {
  requestId: 'unknown',
  ipAddress: 'unknown',
  userAgent: undefined,
};

/** Origin of a Hono request: the client address as the pipeline determines it (proxies!). */
export function originOf(c: Context<AppEnv>): RequestOrigin {
  const userAgent = c.req.header('User-Agent');
  return {
    requestId: c.get('requestId'),
    ipAddress: kernelOf(c).clientIp(c),
    userAgent: userAgent === undefined ? undefined : userAgent.slice(0, 300),
  };
}

export function withOrigin<T>(origin: RequestOrigin, fn: () => Promise<T>): Promise<T> {
  return storage.run(origin, fn);
}

export function currentOrigin(): RequestOrigin {
  return storage.getStore() ?? UNKNOWN_ORIGIN;
}
