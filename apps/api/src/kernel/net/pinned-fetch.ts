// A `fetch` for calls to a server a workspace names (AI provider, compatible gateway): https only,
// the host is resolved once and checked (`resolveHost`), and the connection goes to exactly that
// address – the TLS certificate is still checked against the host name. Redirects are never
// followed (a 3xx comes back as it is), the answer has a size limit, and every request has a time
// limit. Errors carry a kind, never a host name, an address, a header or a body.
import { request as httpsRequest } from 'node:https';
import type { LookupFunction } from 'node:net';
import {
  isAllowedPublicPort,
  NetTargetError,
  portOfUrl,
  resolveHost,
  systemLookup,
  type Lookup,
} from './address.ts';

export type OutgoingHttpFailure = 'insecure_url' | 'response_too_large' | 'connection_failed';

export class OutgoingHttpError extends Error {
  readonly kind: OutgoingHttpFailure;

  constructor(kind: OutgoingHttpFailure) {
    super(`Outgoing request failed: ${kind}`);
    this.name = 'OutgoingHttpError';
    this.kind = kind;
  }
}

export interface PinnedFetchOptions {
  /** Private, loopback and link-local targets – development and tests only. */
  readonly allowPrivateHosts: boolean;
  readonly lookup?: Lookup;
  /** Largest answer body accepted, in bytes. */
  readonly maxResponseBytes: number;
  /** Time limit for one request, connection to last byte. */
  readonly timeoutMs: number;
  /** Additional trusted certificates (tests with a local TLS server). */
  readonly ca?: string;
}

export type PinnedFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

function bodyOf(body: RequestInit['body']): Uint8Array | string | undefined {
  if (body === undefined || body === null) return undefined;
  if (typeof body === 'string') return body;
  if (body instanceof Uint8Array) return body;
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  // Streams and forms are not needed by the callers; refusing them keeps the size known.
  throw new OutgoingHttpError('connection_failed');
}

function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException('The operation was aborted', 'AbortError');
}

const NO_BODY_STATUSES = new Set([101, 204, 205, 304]);

export function createPinnedFetch(options: PinnedFetchOptions): PinnedFetch {
  const lookup = options.lookup ?? systemLookup;
  return async (input, init = {}) => {
    if (input instanceof Request) throw new OutgoingHttpError('connection_failed');
    const url = new URL(input);
    if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') {
      throw new OutgoingHttpError('insecure_url');
    }
    const signal = init.signal ?? undefined;
    if (signal?.aborted) throw abortReason(signal);

    const target = await resolveHost(
      url.hostname,
      { allowPrivateHosts: options.allowPrivateHosts },
      lookup,
    );
    if (!target.internal && !isAllowedPublicPort(portOfUrl(url))) {
      throw new NetTargetError('host_not_allowed');
    }
    // The one answer of the check is the only address this connection may use.
    const pinned: LookupFunction = (_host, lookupOptions, callback) => {
      if (lookupOptions.all) {
        callback(null, [{ address: target.address, family: target.family }]);
      } else {
        callback(null, target.address, target.family);
      }
    };

    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((value, name) => {
      headers[name] = value;
    });
    const body = bodyOf(init.body);

    return new Promise<Response>((resolve, reject) => {
      let settled = false;
      const fail = (error: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        req.destroy();
        reject(error instanceof Error ? error : new OutgoingHttpError('connection_failed'));
      };
      const onAbort = () => {
        if (signal) fail(abortReason(signal));
      };
      const timer = setTimeout(() => {
        fail(new NetTargetError('timeout'));
      }, options.timeoutMs);

      const req = httpsRequest(
        {
          protocol: 'https:',
          hostname: url.hostname,
          port: url.port === '' ? 443 : Number(url.port),
          path: `${url.pathname}${url.search}`,
          method: init.method ?? 'GET',
          headers,
          lookup: pinned,
          // A fresh connection per request: no socket of another target is ever reused.
          agent: false,
          ...(target.servername ? { servername: target.servername } : {}),
          ...(options.ca ? { ca: options.ca } : {}),
        },
        (res) => {
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (chunk: Buffer) => {
            size += chunk.length;
            if (size > options.maxResponseBytes) {
              fail(new OutgoingHttpError('response_too_large'));
              return;
            }
            chunks.push(chunk);
          });
          res.on('error', () => {
            fail(new OutgoingHttpError('connection_failed'));
          });
          res.on('end', () => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            const responseHeaders = new Headers();
            for (let index = 0; index + 1 < res.rawHeaders.length; index += 2) {
              const name = res.rawHeaders[index];
              const value = res.rawHeaders[index + 1];
              if (name !== undefined && value !== undefined) responseHeaders.append(name, value);
            }
            const raw = res.statusCode ?? 502;
            const status = raw >= 200 && raw <= 599 ? raw : 502;
            resolve(
              new Response(
                NO_BODY_STATUSES.has(status) ? null : new Uint8Array(Buffer.concat(chunks)),
                { status, statusText: res.statusMessage ?? '', headers: responseHeaders },
              ),
            );
          });
        },
      );
      req.on('error', () => {
        fail(new OutgoingHttpError('connection_failed'));
      });
      signal?.addEventListener('abort', onAbort, { once: true });
      // Aborted while the host was resolved: the listener came too late to hear it.
      if (signal?.aborted) onAbort();
      if (body === undefined) req.end();
      else req.end(body);
    });
  };
}
