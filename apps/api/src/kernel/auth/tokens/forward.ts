// Calling a token route from inside a token route. The MCP endpoint runs every
// tool as a request to the public API with the caller's own token: through the whole pipeline,
// the token check, the route's scope and permission, validation and rate limits, in its own unit
// of work. There is no second way into the services, so a tool can never do more than the same
// call over HTTP.
import type { Context } from 'hono';
import type { AppEnv } from '../../contract.ts';
import type { Logger } from '../../logger.ts';
import { kernelOf } from '../../http/kernel-binding.ts';
import { API_BASE_PATH } from '../../http/pipeline.ts';

export interface ForwardedCall {
  readonly method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Below `/api/v1`, starting with `/`, e.g. `/contacts`. IDs must be validated by the caller. */
  readonly path: string;
  readonly query?: Readonly<Record<string, string | number | boolean | undefined>>;
  readonly body?: unknown;
}

/**
 * Sends `call` with the `Authorization` header of the current request. Only for routes with
 * `kind: 'token'`: the header is the token the kernel already checked.
 */
export function forwardAsToken(c: Context<AppEnv>, call: ForwardedCall): Promise<Response> {
  const kernel = kernelOf(c);
  const authorization = c.req.header('Authorization');
  if (authorization === undefined) throw new Error('forwardAsToken needs a token request');
  if (!call.path.startsWith('/') || call.path.includes('..') || call.path.includes('//')) {
    throw new Error('forwardAsToken needs a path below the API');
  }
  const url = new URL(`${API_BASE_PATH}${call.path}`, kernel.publicOrigin);
  for (const [name, value] of Object.entries(call.query ?? {})) {
    if (value !== undefined) url.searchParams.set(name, String(value));
  }
  const headers = new Headers({ Authorization: authorization, Accept: 'application/json' });
  // The client address of the outer request counts for the inner ones too (rate limit per IP).
  const forwardedFor = c.req.header('X-Forwarded-For');
  if (forwardedFor !== undefined) headers.set('X-Forwarded-For', forwardedFor);
  let body: string | undefined;
  if (call.body !== undefined) {
    body = JSON.stringify(call.body);
    headers.set('Content-Type', 'application/json');
  }
  const request = new Request(url, {
    method: call.method,
    headers,
    ...(body === undefined ? {} : { body }),
  });
  return kernel.dispatch(request, c.env);
}

/**
 * The logger for a token route, with the request ID and the token ID. Log what happened (a tool
 * name, a status), never the data of the call.
 */
export function tokenLogger(c: Context<AppEnv>): Logger {
  return kernelOf(c).runtime.logger.child({
    requestId: c.get('requestId'),
    tokenId: c.get('token').tokenId,
  });
}
