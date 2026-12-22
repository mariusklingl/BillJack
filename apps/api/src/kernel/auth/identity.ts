// The identity part of the kernel, assembled once per process: better-auth, the session
// resolver, password policy, sign-in throttle and the settings from the environment.
import { schema } from '@billjack/db';
import { isAPIError } from 'better-auth/api';
import { eq } from 'drizzle-orm';
import type { Context } from 'hono';
import type { AppEnv } from '../contract.ts';
import { AppError } from '../errors.ts';
import { kernelOf } from '../http/kernel-binding.ts';
import { enqueueSystemMail } from '../mailer/mail-job.ts';
import { passwordResetMail } from '../mailer/templates.ts';
import type { KernelRuntime } from '../runtime.ts';
import { recordSecurityEvent } from '../security-events/security-events.ts';
import {
  CLIENT_IP_HEADER,
  cookiePrefix,
  createBetterAuth,
  recoveryCodeHasher,
  type AuthSettings,
  type BetterAuthInstance,
} from './better-auth.ts';
import { accountKey, codeKey, createLoginThrottle, type LoginThrottle } from './login-throttle.ts';
import { createPasswordPolicy, type BreachFetch, type PasswordPolicy } from './passwords.ts';
import { currentOrigin } from './request-origin.ts';
import { createAuthSessionResolver, type AuthSessionResolver } from './session-resolver.ts';

export interface IdentitySettings extends AuthSettings {
  /** `SETUP_TOKEN`: without it the first-start setup is closed. */
  readonly setupToken: string | undefined;
  /** `PASSWORD_BREACH_CHECK`: k-anonymity check against known breaches. */
  readonly breachCheck: boolean;
}

export interface Identity {
  readonly runtime: KernelRuntime;
  readonly settings: IdentitySettings;
  readonly auth: BetterAuthInstance;
  readonly sessions: AuthSessionResolver;
  readonly passwords: PasswordPolicy;
  readonly throttle: LoginThrottle;
  readonly hashRecoveryCode: (code: string) => string;
  /** Links in mails point here (`PUBLIC_URL`), never to a host taken from a request. */
  readonly publicOrigin: string;
}

export interface IdentityOptions {
  /** Replaces `fetch` for the breach check (tests). */
  readonly breachFetch?: BreachFetch;
}

export function createIdentity(
  runtime: KernelRuntime,
  settings: IdentitySettings,
  options: IdentityOptions = {},
): Identity {
  const publicOrigin = new URL(settings.publicUrl).origin;
  const throttle = createLoginThrottle(runtime.now);
  const auth = createBetterAuth(settings, {
    db: runtime.db,
    now: runtime.now,
    logger: runtime.logger.child({ component: 'auth' }),
    sendPasswordReset: async ({ userId, email, token }) => {
      const [user] = await runtime.db
        .select({ disabledAt: schema.users.disabledAt })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .limit(1);
      if (!user || user.disabledAt !== null) return; // a locked account gets no link
      const origin = currentOrigin();
      // The token travels in the fragment: it never reaches a server log or a Referer header.
      const resetUrl = `${publicOrigin}/reset-password#token=${encodeURIComponent(token)}`;
      await runtime.db.transaction(async (tx) => {
        await enqueueSystemMail(
          runtime,
          tx,
          origin.requestId,
          passwordResetMail({ to: email, resetUrl }),
        );
        await recordSecurityEvent(tx, origin, runtime.now(), {
          kind: 'auth.password_reset_requested',
          userId,
        });
      });
    },
    // Whoever reset the password owns the mailbox: brakes that strangers may have filled for
    // this account end here (the guesser of the old password no longer reaches the code step).
    afterPasswordReset: ({ userId, email }) => {
      throttle.reset(accountKey(email));
      throttle.reset(codeKey(userId));
    },
  });
  return {
    runtime,
    settings,
    auth,
    sessions: createAuthSessionResolver({
      auth,
      db: runtime.db,
      now: runtime.now,
      logger: runtime.logger,
      settings,
    }),
    passwords: createPasswordPolicy({
      breachCheck: settings.breachCheck,
      logger: runtime.logger.child({ component: 'auth' }),
      ...(options.breachFetch ? { fetch: options.breachFetch } : {}),
    }),
    throttle,
    hashRecoveryCode: recoveryCodeHasher(settings.secret),
    publicOrigin,
  };
}

/** better-auth cookies a call may see. */
export type AuthCookie = 'session_token' | 'two_factor' | 'dont_remember';

/** Keeps only the named better-auth cookies of a `Cookie` header. */
export function selectCookies(
  header: string | undefined,
  production: boolean,
  names: readonly AuthCookie[],
): string | undefined {
  if (!header) return undefined;
  const wanted = new Set(names.map((name) => `${cookiePrefix(production)}.${name}`));
  const kept = header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => wanted.has(part.slice(0, Math.max(0, part.indexOf('=')))));
  return kept.length > 0 ? kept.join('; ') : undefined;
}

/**
 * Headers for a call of `auth.api.*`: the selected cookies, the user agent and the client address
 * as the pipeline determined it. Nothing else from the client is passed on – in particular, a
 * sign-in step never sees the session cookie and a session step never the challenge cookie.
 */
export function authHeaders(
  c: Context<AppEnv>,
  identity: Identity,
  cookies: readonly AuthCookie[],
): Headers {
  const headers = new Headers();
  const cookie = selectCookies(c.req.header('Cookie'), identity.settings.production, cookies);
  if (cookie) headers.set('cookie', cookie);
  const userAgent = c.req.header('User-Agent');
  if (userAgent) headers.set('user-agent', userAgent.slice(0, 300));
  headers.set(CLIENT_IP_HEADER, kernelOf(c).clientIp(c));
  // The pipeline already rejected every state-changing request from another origin.
  headers.set('origin', identity.publicOrigin);
  return headers;
}

/** Copies the cookies better-auth set (session, second-factor challenge) onto our response. */
export function forwardCookies(c: Context<AppEnv>, headers: Headers): void {
  for (const cookie of headers.getSetCookie()) c.header('Set-Cookie', cookie, { append: true });
}

/** The status of a better-auth error, or undefined for anything else. */
export function authErrorStatus(error: unknown): number | undefined {
  return isAPIError(error) ? error.statusCode : undefined;
}

/** The better-auth error code (e.g. `INVALID_CODE`), or undefined. */
export function authErrorCode(error: unknown): string | undefined {
  if (!isAPIError(error)) return undefined;
  const code: unknown = error.body?.code;
  return typeof code === 'string' ? code : undefined;
}

export function invalidCredentials(): AppError {
  return new AppError(401, 'INVALID_CREDENTIALS', 'E-mail address or password is wrong');
}

export function invalidCode(): AppError {
  return new AppError(401, 'INVALID_CODE', 'The code is wrong or expired');
}
