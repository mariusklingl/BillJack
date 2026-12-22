// Browser-facing protections of every response and every state-changing request
// (docs/security.md §2, §6).
import type { Context } from 'hono';
import { AppError } from '../errors.ts';

/**
 * The API only answers JSON and files: nothing it sends may run scripts, be framed or load
 * anything. The single-page app is served separately with its own (script-src 'self') policy.
 */
export const API_CONTENT_SECURITY_POLICY =
  "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";

const PERMISSIONS_POLICY =
  'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()';

/** HSTS only in production: a development server on plain HTTP must stay reachable. */
const HSTS = 'max-age=63072000; includeSubDomains';

export function applySecurityHeaders(response: Response, production: boolean): Response {
  let target = response;
  try {
    target.headers.set('X-Content-Type-Options', 'nosniff');
  } catch {
    // Immutable headers (e.g. a response from fetch): copy the response once.
    target = new Response(response.body, response);
    target.headers.set('X-Content-Type-Options', 'nosniff');
  }
  const headers = target.headers;
  if (!headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', API_CONTENT_SECURITY_POLICY);
  }
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('Cross-Origin-Opener-Policy', 'same-origin');
  headers.set('Cross-Origin-Resource-Policy', 'same-origin');
  headers.set('Permissions-Policy', PERMISSIONS_POLICY);
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  headers.delete('X-Powered-By');
  headers.delete('Server');
  if (production) headers.set('Strict-Transport-Security', HSTS);
  return target;
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export function isStateChanging(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/**
 * True when the request presents an API token (`Authorization` header) instead of a session
 * cookie. Such a request is never matched to a session (`access()`), so the Origin check –
 * protection against requests a browser sends with its cookies on another site's behalf – does
 * not apply to it. CORS stays closed: the API sends no `Access-Control-Allow-*` header.
 */
export function isTokenRequest(c: Context): boolean {
  return c.req.header('Authorization') !== undefined;
}

/**
 * CSRF protection in addition to `SameSite=Strict` cookies: a state-changing request must carry
 * an `Origin` header equal to the public origin of the instance. A missing header is rejected.
 */
export function assertSameOrigin(c: Context, publicOrigin: string): void {
  if (!isStateChanging(c.req.method)) return;
  const origin = c.req.header('Origin');
  if (origin !== publicOrigin) {
    throw new AppError(403, 'ORIGIN_REJECTED', 'Request origin not allowed');
  }
}

/** The canonical origin of a URL: scheme, host and port, no path. */
export function originOf(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('PUBLIC_URL must use http or https');
  }
  return parsed.origin;
}

/**
 * The client address for rate limits. Without a proxy it is the socket peer. Behind `hops`
 * trusted reverse proxies (Caddy) it is the entry that many places from the right of
 * `X-Forwarded-For` – entries further left are written by the client and are never trusted.
 */
export function clientAddress(
  forwardedFor: string | undefined,
  socketAddress: string | undefined,
  hops: number,
): string {
  if (hops > 0 && forwardedFor) {
    const chain = forwardedFor
      .split(',')
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
    const candidate = chain[chain.length - hops];
    if (candidate && /^[0-9a-fA-F:.]{2,45}$/.test(candidate)) return candidate;
  }
  return socketAddress ?? 'unknown';
}
