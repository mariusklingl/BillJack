// The account behind a pending second-factor challenge.
//
// After the right password better-auth sets a signed challenge cookie (`two_factor`) whose value
// names a verification row holding the user ID. The code step needs that ID before better-auth
// answers – to brake guessing per account and to name the account in the security event – while
// better-auth's errors carry no user. The cookie is checked like better-auth checks it (HMAC-SHA256
// with AUTH_SECRET, base64) and the row is read through better-auth's own adapter, which knows
// how identifiers are stored. Without a valid, unexpired challenge the answer is null: whoever
// does not know the password never gets a user ID here.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Context } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AppEnv } from '../contract.ts';
import { cookiePrefix } from './better-auth.ts';
import type { Identity } from './identity.ts';

export async function challengeUserId(
  c: Context<AppEnv>,
  identity: Identity,
): Promise<string | null> {
  const raw = getCookie(c, `${cookiePrefix(identity.settings.production)}.two_factor`);
  if (!raw || raw.length > 200) return null;
  const dot = raw.lastIndexOf('.');
  if (dot < 1) return null;
  const value = raw.slice(0, dot);
  const given = Buffer.from(raw.slice(dot + 1), 'base64');
  const expected = createHmac('sha256', identity.settings.secret).update(value, 'utf8').digest();
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const context = await identity.auth.$context;
  const verification = await context.internalAdapter.findVerificationValue(value);
  // Wall clock on purpose: better-auth stamps and checks the challenge with it.
  if (!verification || new Date(verification.expiresAt).getTime() <= Date.now()) return null;
  return verification.value;
}
