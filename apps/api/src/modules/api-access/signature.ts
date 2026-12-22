// Signing a webhook delivery: `X-BillJack-Signature: t=<unix seconds>,v1=<hex>` with
// v1 = HMAC-SHA256(secret, "<t>.<body>"). The receiver recomputes it over the raw body, compares in
// constant time and refuses old time stamps (replays). `verifyWebhookSignature` is the reference
// implementation the documentation (docs/api.md) describes.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { WEBHOOK_SECRET_PATTERN } from '@billjack/contracts';

export const WEBHOOK_SECRET_PREFIX = 'whsec_';

/** The purpose a webhook secret is sealed for (bound together with the workspace). */
export const WEBHOOK_SECRET_PURPOSE = 'webhook.signing';

export function newWebhookSecret(): string {
  const secret = `${WEBHOOK_SECRET_PREFIX}${randomBytes(32).toString('base64url')}`;
  if (!WEBHOOK_SECRET_PATTERN.test(secret)) throw new Error('Unexpected webhook secret format');
  return secret;
}

export function signatureOf(secret: string, timestamp: number, body: string): string {
  return createHmac('sha256', secret)
    .update(`${String(timestamp)}.${body}`, 'utf8')
    .digest('hex');
}

export function signatureHeader(secret: string, timestamp: number, body: string): string {
  return `t=${String(timestamp)},v1=${signatureOf(secret, timestamp, body)}`;
}

/**
 * Checks a signature header against the raw body. `toleranceSeconds` limits the age of the time
 * stamp (default 5 minutes).
 */
export function verifyWebhookSignature(input: {
  readonly secret: string;
  readonly header: string;
  readonly body: string;
  readonly nowSeconds: number;
  readonly toleranceSeconds?: number;
}): boolean {
  const parts = new Map(
    input.header.split(',').map((part) => {
      const [key = '', ...rest] = part.trim().split('=');
      return [key, rest.join('=')] as const;
    }),
  );
  const timestamp = Number(parts.get('t'));
  const given = parts.get('v1') ?? '';
  if (!Number.isInteger(timestamp) || !/^[0-9a-f]{64}$/.test(given)) return false;
  if (Math.abs(input.nowSeconds - timestamp) > (input.toleranceSeconds ?? 300)) return false;
  const expected = Buffer.from(signatureOf(input.secret, timestamp, input.body), 'hex');
  return timingSafeEqual(expected, Buffer.from(given, 'hex'));
}
