// API tokens on the wire: `bj_` + 256 random bits in base64url. BillJack keeps
// only the SHA-256 hash (a token has full entropy, so a fast hash is enough – nothing to guess)
// and `bj_` + 8 characters to recognise it. The token itself exists once, in the answer that
// creates it.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  API_TOKEN_DISPLAY_PREFIX_LENGTH,
  API_TOKEN_PATTERN,
  API_TOKEN_PREFIX,
} from '@billjack/contracts';

export interface IssuedToken {
  /** The token in plain text – hand it out once, never store or log it. */
  readonly token: string;
  readonly hash: string;
  readonly prefix: string;
}

export function hashApiToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function isApiTokenFormat(value: string): boolean {
  return API_TOKEN_PATTERN.test(value);
}

export function issueApiToken(): IssuedToken {
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;
  return {
    token,
    hash: hashApiToken(token),
    prefix: token.slice(0, API_TOKEN_DISPLAY_PREFIX_LENGTH),
  };
}

/** Compares two hex hashes in constant time. */
export function sameHash(left: string, right: string): boolean {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && a.length > 0 && timingSafeEqual(a, b);
}

/**
 * The token of an `Authorization: Bearer …` header, or `null` when the header is missing or is not
 * a BillJack token (answered with 401; such a value is never looked up).
 */
export function bearerTokenOf(header: string | undefined): string | null {
  if (header === undefined) return null;
  const match = /^Bearer[ ]+(\S+)[ ]*$/i.exec(header);
  const token = match?.[1];
  return token !== undefined && isApiTokenFormat(token) ? token : null;
}
