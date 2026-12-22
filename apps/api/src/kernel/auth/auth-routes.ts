// Sign-in, second factor and password reset under /api/v1/auth (public routes).
//
// The order of a sign-in:
//   POST /auth/sign-in               email + password → next: two_factor | two_factor_setup
//   POST /auth/sign-in/two-factor    code from the app → next: done (new session, new cookie)
//   POST /auth/sign-in/recovery-code one recovery code instead of the app
// An account without a second factor gets a session that can do nothing but set it up:
//   POST /auth/two-factor/setup      password → otpauth URI + recovery codes (shown once)
//   POST /auth/two-factor/confirm    first code → second factor on, new session, next: done
//
// Every answer about credentials is the same whether the account exists or not; failures are
// braked per account and per client address (login-throttle.ts). The account brake of the
// password step does not stop a known device of the account (known-device.ts), so strangers who
// know the address cannot keep the owner out. The code step is braked per account as well –
// reachable only with the right password – and the owner is told by mail (sign-in-notice.ts).
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../contract.ts';
import { AppError, conflict } from '../errors.ts';
import { access, unauthenticated } from '../http/access.ts';
import { kernelOf, type RateLimitRule } from '../http/kernel-binding.ts';
import { enforceRateLimit, rateLimited } from '../http/rate-limit.ts';
import { validate } from '../http/validate.ts';
import { recordSecurityEvent } from '../security-events/security-events.ts';
import {
  authErrorCode,
  authErrorStatus,
  authHeaders,
  forwardCookies,
  invalidCode,
  invalidCredentials,
  type Identity,
} from './identity.ts';
import { challengeUserId } from './challenge.ts';
import { knownDeviceKey, rememberDevice } from './known-device.ts';
import { accountKey, addressKey, codeKey, userKey, type ThrottleKey } from './login-throttle.ts';
import { originOf, withOrigin } from './request-origin.ts';
import {
  authStepResponseSchema,
  forgotPasswordRequestSchema,
  recoveryCodeRequestSchema,
  resetPasswordRequestSchema,
  signInRequestSchema,
  totpCodeRequestSchema,
  twoFactorSetupRequestSchema,
  twoFactorSetupResponseSchema,
  type AuthStepResponse,
} from '@billjack/contracts';
import { recordSecondFactorFailure, recordSignIn } from './sign-in-notice.ts';

/** Stricter than the general limit: per client address, for every credential route. */
export const AUTH_RATE_LIMIT: RateLimitRule = { limit: 30, windowSeconds: 60 };
/** Password reset mails per address typed and per client address. */
export const FORGOT_RATE_LIMIT: RateLimitRule = { limit: 3, windowSeconds: 60 * 60 };
export const FORGOT_IP_RATE_LIMIT: RateLimitRule = { limit: 10, windowSeconds: 15 * 60 };
/** "Forgot password" always takes at least this long, so its timing reveals nothing. */
export const FORGOT_MIN_DURATION_MS = 400;

async function limitAddress(
  c: Context<AppEnv>,
  scope: string,
  rule: RateLimitRule = AUTH_RATE_LIMIT,
): Promise<void> {
  const kernel = kernelOf(c);
  await enforceRateLimit(kernel.rateLimiter, `${scope}:${kernel.clientIp(c)}`, rule);
}

/** Runs `fn` and resolves no earlier than `minimumMs` after the start. */
async function atLeast<T>(minimumMs: number, fn: () => Promise<T>): Promise<T> {
  const started = performance.now();
  try {
    return await fn();
  } finally {
    const remaining = minimumMs - (performance.now() - started);
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
  }
}

/** A failure better-auth answered with 4xx; anything else is a real error and is rethrown. */
function isClientFailure(error: unknown): boolean {
  const status = authErrorStatus(error);
  return status !== undefined && status >= 400 && status < 500;
}

async function userIdByEmail(identity: Identity, email: string): Promise<string | null> {
  const [user] = await identity.runtime.db
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(eq(schema.users.email, email.trim().toLowerCase()))
    .limit(1);
  return user?.id ?? null;
}

const step = (next: AuthStepResponse['next']): AuthStepResponse =>
  authStepResponseSchema.parse({ next });

export function createAuthRoutes(identity: Identity) {
  const { runtime } = identity;

  /** Completes a sign-in with the second factor (code from the app or a recovery code). */
  async function completeSignIn(
    c: Context<AppEnv>,
    method: 'totp' | 'recovery_code',
    code: string,
  ): Promise<Response> {
    await limitAddress(c, 'auth');
    const origin = originOf(c);
    // The account whose password was right; null without a valid challenge (then there is
    // nothing to verify and no account counter a stranger could touch).
    const userId = await challengeUserId(c, identity);
    const keys: ThrottleKey[] = [addressKey(origin.ipAddress)];
    if (userId !== null) keys.push(codeKey(userId));
    identity.throttle.assertAllowed(keys);
    // Only the challenge cookie: with a session cookie better-auth would "verify" that session
    // instead of finishing this sign-in.
    const headers = authHeaders(c, identity, ['two_factor', 'dont_remember']);
    let result;
    try {
      result = await withOrigin(origin, () =>
        method === 'totp'
          ? identity.auth.api.verifyTOTP({
              body: { code, trustDevice: false },
              headers,
              returnHeaders: true,
            })
          : identity.auth.api.verifyBackupCode({
              body: { code: identity.hashRecoveryCode(code), trustDevice: false },
              headers,
              returnHeaders: true,
            }),
      );
    } catch (error) {
      if (!isClientFailure(error)) throw error;
      identity.throttle.recordFailure(keys);
      await recordSecondFactorFailure(runtime, origin, userId, {
        method,
        reason: authErrorCode(error) ?? 'unknown',
      });
      if (authErrorStatus(error) === 429) throw rateLimited(15 * 60);
      throw invalidCode();
    }
    forwardCookies(c, result.headers);
    const user = result.response.user;
    identity.throttle.reset(codeKey(user.id));
    if (method === 'recovery_code') {
      await recordSecurityEvent(runtime.db, origin, runtime.now(), {
        kind: 'auth.recovery_code_used',
        userId: user.id,
      });
    }
    await recordSignIn(runtime, origin, user.id, method);
    rememberDevice(c, identity, accountKey(user.email));
    return c.json(step('done'));
  }

  /** The session of a request whose second factor is still missing (enrolment). */
  async function enrollingSession(c: Context<AppEnv>) {
    const session = await identity.sessions.details(c.req.raw);
    if (!session) throw unauthenticated();
    if (session.twoFactorEnabled) {
      throw conflict('TWO_FACTOR_ALREADY_ENABLED', 'The second factor is already set up');
    }
    return session;
  }

  return new Hono<AppEnv>()
    .post(
      '/sign-in',
      access({ kind: 'public' }),
      validate('json', signInRequestSchema),
      async (c) => {
        await limitAddress(c, 'auth');
        const { email, password } = c.req.valid('json');
        const origin = originOf(c);
        const account = accountKey(email);
        // A device that completed a sign-in of this account before is braked by its own counter
        // instead of the account's, which anyone knowing the address can fill. Checked before the
        // password, like every brake: a 429 never says whether the password was right.
        const device = knownDeviceKey(c, identity, account);
        const keys = [device ?? account, addressKey(origin.ipAddress)];
        identity.throttle.assertAllowed(keys);
        let result;
        try {
          result = await withOrigin(origin, () =>
            identity.auth.api.signInEmail({
              body: { email, password, rememberMe: true },
              headers: authHeaders(c, identity, []),
              returnHeaders: true,
            }),
          );
        } catch (error) {
          if (!isClientFailure(error)) throw error;
          // A failure from a known device counts for the account as well.
          identity.throttle.recordFailure(device ? [...keys, account] : keys);
          // The user ID only for an existing account – never the address typed.
          await recordSecurityEvent(runtime.db, origin, runtime.now(), {
            kind: 'auth.failed',
            userId: await userIdByEmail(identity, email),
            details: { stage: 'password' },
          });
          throw invalidCredentials();
        }
        identity.throttle.reset(device ?? account);
        forwardCookies(c, result.headers);
        const response: unknown = result.response;
        const needsCode =
          typeof response === 'object' &&
          response !== null &&
          'twoFactorRedirect' in response &&
          response.twoFactorRedirect === true;
        return c.json(step(needsCode ? 'two_factor' : 'two_factor_setup'));
      },
    )
    .post(
      '/sign-in/two-factor',
      access({ kind: 'public' }),
      validate('json', totpCodeRequestSchema),
      (c) => completeSignIn(c, 'totp', c.req.valid('json').code),
    )
    .post(
      '/sign-in/recovery-code',
      access({ kind: 'public' }),
      validate('json', recoveryCodeRequestSchema),
      (c) => completeSignIn(c, 'recovery_code', c.req.valid('json').code),
    )
    .post(
      '/two-factor/setup',
      access({ kind: 'public' }),
      validate('json', twoFactorSetupRequestSchema),
      async (c) => {
        await limitAddress(c, 'auth');
        const session = await enrollingSession(c);
        const keys = [userKey(session.userId)];
        identity.throttle.assertAllowed(keys);
        let result;
        try {
          result = await identity.auth.api.enableTwoFactor({
            body: { password: c.req.valid('json').password, method: 'totp', issuer: 'BillJack' },
            headers: authHeaders(c, identity, ['session_token']),
          });
        } catch (error) {
          if (!isClientFailure(error)) throw error;
          identity.throttle.recordFailure(keys);
          throw invalidCredentials();
        }
        identity.throttle.reset(keys[0] ?? userKey(session.userId));
        if (result.method !== 'totp' || !result.totpURI || !result.backupCodes) {
          throw new Error('two-factor setup returned no TOTP secret');
        }
        return c.json(
          twoFactorSetupResponseSchema.parse({
            totpUri: result.totpURI,
            recoveryCodes: result.backupCodes,
          }),
        );
      },
    )
    .post(
      '/two-factor/confirm',
      access({ kind: 'public' }),
      validate('json', totpCodeRequestSchema),
      async (c) => {
        await limitAddress(c, 'auth');
        const session = await enrollingSession(c);
        const origin = originOf(c);
        const keys = [userKey(session.userId)];
        identity.throttle.assertAllowed(keys);
        let result;
        try {
          result = await withOrigin(origin, () =>
            identity.auth.api.verifyTOTP({
              body: { code: c.req.valid('json').code, trustDevice: false },
              headers: authHeaders(c, identity, ['session_token']),
              returnHeaders: true,
            }),
          );
        } catch (error) {
          if (!isClientFailure(error)) throw error;
          identity.throttle.recordFailure(keys);
          throw invalidCode();
        }
        forwardCookies(c, result.headers);
        await recordSecurityEvent(runtime.db, origin, runtime.now(), {
          kind: 'auth.two_factor_enabled',
          userId: session.userId,
        });
        await recordSignIn(runtime, origin, session.userId, 'totp');
        rememberDevice(c, identity, accountKey(session.email));
        return c.json(step('done'));
      },
    )
    .post('/sign-out', access({ kind: 'public' }), async (c) => {
      const session = await identity.sessions.details(c.req.raw);
      if (session) {
        const result = await identity.auth.api.signOut({
          headers: authHeaders(c, identity, ['session_token']),
          returnHeaders: true,
        });
        forwardCookies(c, result.headers);
        await recordSecurityEvent(runtime.db, originOf(c), runtime.now(), {
          kind: 'auth.signed_out',
          userId: session.userId,
        });
      }
      return c.body(null, 204);
    })
    .post(
      '/password/forgot',
      access({ kind: 'public' }),
      validate('json', forgotPasswordRequestSchema),
      async (c) => {
        const { email } = c.req.valid('json');
        await limitAddress(c, 'forgot', FORGOT_IP_RATE_LIMIT);
        await enforceRateLimit(
          kernelOf(c).rateLimiter,
          `forgot:${accountKey(email).key}`,
          FORGOT_RATE_LIMIT,
        );
        const origin = originOf(c);
        await atLeast(FORGOT_MIN_DURATION_MS, () =>
          withOrigin(origin, () =>
            identity.auth.api.requestPasswordReset({ body: { email: email.toLowerCase() } }),
          ),
        );
        return c.json({ status: 'accepted' as const }, 202);
      },
    )
    .post(
      '/password/reset',
      access({ kind: 'public' }),
      validate('json', resetPasswordRequestSchema),
      async (c) => {
        await limitAddress(c, 'reset', FORGOT_IP_RATE_LIMIT);
        const { token, newPassword } = c.req.valid('json');
        await identity.passwords.assertAcceptable(newPassword);
        try {
          await withOrigin(originOf(c), () =>
            identity.auth.api.resetPassword({ body: { token, newPassword } }),
          );
        } catch (error) {
          if (!isClientFailure(error)) throw error;
          // Unknown, used and expired tokens look the same.
          throw new AppError(400, 'RESET_TOKEN_INVALID', 'The link is invalid or has expired');
        }
        return c.json({ status: 'done' as const });
      },
    );
}
