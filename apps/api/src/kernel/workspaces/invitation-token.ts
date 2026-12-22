// Invitation links (docs/security.md §4): 32 random bytes, Base64url in the link, only
// the SHA-256 is stored. 7 days, usable once, bound to the invited address.
import { createHash, randomBytes } from 'node:crypto';

export const INVITATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/** 32 bytes in Base64url without padding are exactly 43 characters. */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function isWellFormedToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}

export function hashInvitationToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createInvitationToken(): { token: string; tokenHash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, tokenHash: hashInvitationToken(token) };
}

/**
 * The link for the invited person. The token travels in the fragment, so it never reaches a
 * server log or a Referer header; the interface reads it and calls the API.
 */
export function acceptUrlFor(publicOrigin: string, token: string): string {
  return `${publicOrigin}/invitation#${token}`;
}
