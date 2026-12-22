// Where a webhook may send to, and the sending itself (SSRF protection, docs/security.md §6).
// The host is resolved once per attempt; every address it resolves to must be public, and the
// connection then goes to exactly that address – a second lookup (DNS rebinding) never happens.
// Only `https`; redirects are never followed (a 3xx answer is a failed attempt); a time limit for
// the whole attempt and a size limit for the answer, of which nothing is kept but the status.
//
//   WEBHOOK_ALLOW_PRIVATE_HOSTS  true: private, loopback and link-local targets (and, only there,
//                                plain http) – for a receiver in development and tests. Ignored in
//                                production.
import { request as httpRequest, type IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { LookupAddress } from 'node:dns';
import { isIP, type LookupFunction } from 'node:net';
import type { WebhookFailureKind, WebhookTargetRejection } from '@billjack/contracts';
import {
  isAllowedPublicPort,
  isInternalAddress,
  portOfUrl,
  systemLookup,
  type Lookup,
} from '../../kernel/index.ts';

export interface WebhookPolicy {
  /** Private targets allowed – never in production. */
  readonly allowPrivateHosts: boolean;
}

export const STRICT_WEBHOOK_POLICY: WebhookPolicy = { allowPrivateHosts: false };

/** The policy of this process; unset, empty or unknown values mean the strict default. */
export function webhookPolicyFromEnv(source: NodeJS.ProcessEnv): WebhookPolicy {
  const production = source['NODE_ENV'] === 'production';
  return { allowPrivateHosts: !production && source['WEBHOOK_ALLOW_PRIVATE_HOSTS'] === 'true' };
}

export interface ResolvedWebhookTarget {
  readonly url: URL;
  /** The address to connect to – never resolved again. */
  readonly address: string;
  readonly family: 4 | 6;
}

export type TargetCheck =
  | { readonly ok: true; readonly target: ResolvedWebhookTarget }
  | { readonly ok: false; readonly reason: WebhookTargetRejection };

/** Resolves the host of `url` and checks it against the policy. Never throws. */
export async function checkTarget(
  rawUrl: string,
  policy: WebhookPolicy,
  lookup: Lookup = systemLookup,
): Promise<TargetCheck> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'not_https' };
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:')
    return { ok: false, reason: 'not_https' };
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'not_https' };

  const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  let addresses: readonly string[];
  if (isIP(host) !== 0) {
    addresses = [host];
  } else {
    try {
      addresses = await lookup(host);
    } catch {
      return { ok: false, reason: 'host_not_found' };
    }
  }
  const [address] = addresses;
  if (address === undefined) return { ok: false, reason: 'host_not_found' };

  // One internal answer is enough to refuse: the resolver could hand out any of them.
  const internal = addresses.some(isInternalAddress);
  if (internal && !policy.allowPrivateHosts) return { ok: false, reason: 'private_address' };
  // Plain http only towards a private receiver of a development or test instance.
  if (url.protocol !== 'https:' && !(internal && policy.allowPrivateHosts)) {
    return { ok: false, reason: 'not_https' };
  }
  // A public receiver listens on 443 or an unprivileged port – not on the port of another service.
  if (!internal && !isAllowedPublicPort(portOfUrl(url))) {
    return { ok: false, reason: 'port_not_allowed' };
  }
  return { ok: true, target: { url, address, family: isIP(address) === 6 ? 6 : 4 } };
}

export interface OutgoingDelivery {
  readonly body: string;
  readonly headers: Readonly<Record<string, string>>;
}

export type SendOutcome =
  | { readonly ok: true; readonly status: number }
  | { readonly ok: false; readonly kind: WebhookFailureKind; readonly status: number | null };

export interface SendOptions {
  /** For the whole attempt: connect, send, answer. */
  readonly timeoutMs: number;
  /** At most this much of the answer is read; nothing of it is kept. */
  readonly maxResponseBytes: number;
}

export const DEFAULT_SEND_OPTIONS: SendOptions = { timeoutMs: 10_000, maxResponseBytes: 64 * 1024 };

function failureOf(error: unknown): WebhookFailureKind {
  const code =
    typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : '';
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') return 'timeout';
  if (/^(ERR_TLS|CERT_|DEPTH_ZERO|SELF_SIGNED|UNABLE_TO_|ERR_SSL)/.test(code)) return 'tls_failed';
  return 'connection_failed';
}

/** POSTs the delivery to the resolved address. Never throws; never follows a redirect. */
export function sendDelivery(
  target: ResolvedWebhookTarget,
  delivery: OutgoingDelivery,
  options: SendOptions = DEFAULT_SEND_OPTIONS,
): Promise<SendOutcome> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (outcome: SendOutcome): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(outcome);
    };
    // Every lookup answers with the address that was checked – the host is never resolved again.
    const pinnedLookup: LookupFunction = (_host, lookupOptions, callback) => {
      if (lookupOptions.all) {
        const answer: LookupAddress[] = [{ address: target.address, family: target.family }];
        callback(null, answer);
      } else {
        callback(null, target.address, target.family);
      }
    };
    const https = target.url.protocol === 'https:';
    const send = https ? httpsRequest : httpRequest;
    const request = send(
      target.url,
      {
        method: 'POST',
        lookup: pinnedLookup,
        ...(https && isIP(target.url.hostname) === 0 ? { servername: target.url.hostname } : {}),
        headers: {
          ...delivery.headers,
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': String(Buffer.byteLength(delivery.body)),
          'User-Agent': 'BillJack-Webhooks/1',
          Connection: 'close',
        },
        agent: false,
      },
      (response: IncomingMessage) => {
        const status = response.statusCode ?? 0;
        let received = 0;
        response.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (received > options.maxResponseBytes) response.destroy();
        });
        const done = (): void => {
          if (status >= 200 && status < 300) finish({ ok: true, status });
          else if (status >= 300 && status < 400) finish({ ok: false, kind: 'redirect', status });
          else finish({ ok: false, kind: 'http_status', status: status >= 100 ? status : null });
        };
        response.on('end', done);
        response.on('close', done);
        response.on('error', done);
      },
    );
    const timer = setTimeout(() => {
      request.destroy();
      finish({ ok: false, kind: 'timeout', status: null });
    }, options.timeoutMs);
    request.on('error', (error) => {
      finish({ ok: false, kind: failureOf(error), status: null });
    });
    request.end(delivery.body);
  });
}
