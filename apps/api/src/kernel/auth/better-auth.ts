// The better-auth instance (docs/security.md §3: no home-made sessions or crypto).
//
// better-auth owns: password sign-in, session tokens and their signed cookie, TOTP and recovery
// codes (two-factor plugin, including its per-account lockout), password reset tokens.
// BillJack adds around it (see ADR 0003): Argon2id hashing, closed registration, the session
// columns `authenticated_at` / `active_workspace_id`, idle and absolute lifetime, throttling,
// security events and mail.
//
// The better-auth HTTP handler is never mounted. Every endpoint we use is called through
// `auth.api.*` from a kernel route with its own `access()` declaration, Zod schema and response
// shape – so better-auth endpoints we do not want (sign-up, account deletion, e-mail change, …)
// are unreachable, and session tokens never appear in a response body.
import { createHmac } from 'node:crypto';
import { schema, uuidv7, type Database } from '@billjack/db';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins/two-factor';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Now } from '../clock.ts';
import type { Logger } from '../logger.ts';
import { recordSecurityEvent } from '../security-events/security-events.ts';
import {
  hashPassword,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  verifyPassword,
} from './passwords.ts';
import { currentOrigin } from './request-origin.ts';

/** Header through which the kernel hands the client address (as the pipeline sees it) to better-auth. */
export const CLIENT_IP_HEADER = 'x-billjack-client-ip';

/** Endpoints after which a new session has passed password AND second factor. */
const SECOND_FACTOR_PATHS = new Set([
  '/two-factor/verify-totp',
  '/two-factor/verify-backup-code',
  // Only reachable through POST /session/password, which requires a fresh re-authentication.
  '/change-password',
]);

export interface AuthSettings {
  /** `AUTH_SECRET`: signs cookies, encrypts TOTP secrets, keys recovery-code hashes. */
  readonly secret: string;
  readonly publicUrl: string;
  readonly production: boolean;
  /** Without activity for this long a session ends. */
  readonly sessionIdleMs: number;
  /** A session ends this long after sign-in, active or not. */
  readonly sessionMaxAgeMs: number;
}

export interface AuthDeps {
  readonly db: Database;
  readonly now: Now;
  readonly logger: Logger;
  /** Called by better-auth for a known, enabled account; enqueues the mail. */
  readonly sendPasswordReset: (input: {
    userId: string;
    email: string;
    token: string;
  }) => Promise<void>;
  /** Called after a password was reset through the mailed link. */
  readonly afterPasswordReset: (input: { userId: string; email: string }) => void;
}

/** Cookie names: `__Host-` in production (Secure, Path=/, no Domain), plain in development. */
export function cookiePrefix(production: boolean): string {
  return production ? '__Host-billjack' : 'billjack';
}

/**
 * Recovery codes are stored as keyed hashes, never as text: better-auth compares the stored
 * list with the code it receives, so the routes hash the code typed before handing it over.
 */
export function recoveryCodeHasher(secret: string): (code: string) => string {
  const key = createHmac('sha256', secret).update('billjack.recovery-code.v1').digest();
  return (code) => createHmac('sha256', key).update(code.trim(), 'utf8').digest('hex');
}

const HASHED_CODE = /^[0-9a-f]{64}$/;

export async function firstWorkspaceOf(db: Database, userId: string): Promise<string | null> {
  const [row] = await db
    .select({ id: schema.workspaces.id })
    .from(schema.workspaceMembers)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceMembers.workspaceId))
    .where(and(eq(schema.workspaceMembers.userId, userId), isNull(schema.workspaces.disabledAt)))
    .orderBy(asc(schema.workspaceMembers.createdAt), asc(schema.workspaces.id))
    .limit(1);
  return row?.id ?? null;
}

export function createBetterAuth(settings: AuthSettings, deps: AuthDeps) {
  const hashCode = recoveryCodeHasher(settings.secret);
  const origin = new URL(settings.publicUrl).origin;

  return betterAuth({
    appName: 'BillJack',
    baseURL: origin,
    basePath: '/api/v1/auth',
    secret: settings.secret,
    trustedOrigins: [origin],
    telemetry: { enabled: false },
    database: drizzleAdapter(deps.db, {
      provider: 'pg',
      usePlural: true,
      transaction: true,
      schema: {
        users: schema.users,
        sessions: schema.sessions,
        accounts: schema.accounts,
        verifications: schema.verifications,
        twoFactors: schema.twoFactors,
      },
    }),
    emailAndPassword: {
      enabled: true,
      // Registration is closed: accounts come from setup, invitations and instance admins.
      disableSignUp: true,
      minPasswordLength: PASSWORD_MIN_LENGTH,
      maxPasswordLength: PASSWORD_MAX_LENGTH,
      autoSignIn: false,
      requireEmailVerification: false,
      password: {
        hash: hashPassword,
        verify: ({ hash, password }) => verifyPassword(hash, password),
      },
      resetPasswordTokenExpiresIn: 30 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        await deps.sendPasswordReset({ userId: user.id, email: user.email, token });
      },
      onPasswordReset: async ({ user }) => {
        await recordSecurityEvent(deps.db, currentOrigin(), deps.now(), {
          kind: 'auth.password_reset',
          userId: user.id,
        });
        deps.afterPasswordReset({ userId: user.id, email: user.email });
      },
    },
    user: {
      changeEmail: { enabled: false },
      deleteUser: { enabled: false },
    },
    account: { accountLinking: { enabled: false } },
    session: {
      // Cookie lifetime and stored expiry = the absolute lifetime. better-auth never extends a
      // session; idle and absolute lifetime are enforced by the kernel's resolver.
      expiresIn: Math.ceil(settings.sessionMaxAgeMs / 1000),
      disableSessionRefresh: true,
      // Freshness for sensitive actions is the kernel's re-authentication (REAUTH_MAX_AGE_MS).
      freshAge: 0,
      cookieCache: { enabled: false },
      additionalFields: {
        activeWorkspaceId: { type: 'string', required: false, input: false },
        authenticatedAt: { type: 'date', required: false, input: false },
      },
    },
    verification: { storeIdentifier: 'hashed' },
    // Throttling is the kernel's (login-throttle.ts, rate limits of the pipeline).
    rateLimit: { enabled: false },
    advanced: {
      cookiePrefix: cookiePrefix(settings.production),
      useSecureCookies: false, // the prefix above is set explicitly; `secure` below
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'strict',
        secure: settings.production,
        path: '/',
      },
      ipAddress: { ipAddressHeaders: [CLIENT_IP_HEADER] },
      database: { generateId: () => uuidv7() },
    },
    logger: {
      level: 'warn',
      // Messages only – the extra arguments may carry user data.
      log: (level, message) => {
        const text = `better-auth: ${message}`;
        if (level === 'error') deps.logger.error(text);
        else if (level === 'warn') deps.logger.warn(text);
        else deps.logger.debug(text);
      },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, context) => {
            const [user] = await deps.db
              .select({ disabledAt: schema.users.disabledAt })
              .from(schema.users)
              .where(eq(schema.users.id, session.userId))
              .limit(1);
            // A locked account gets no session – the caller sees the same failure as for a
            // wrong password.
            if (!user || user.disabledAt !== null) return false;
            const now = deps.now();
            const previous = (session as { activeWorkspaceId?: unknown }).activeWorkspaceId;
            return {
              data: {
                createdAt: now,
                updatedAt: now,
                userAgent: (session.userAgent ?? '').slice(0, 300),
                authenticatedAt: SECOND_FACTOR_PATHS.has(context?.path ?? '') ? now : null,
                activeWorkspaceId:
                  typeof previous === 'string'
                    ? previous
                    : await firstWorkspaceOf(deps.db, session.userId),
              },
            };
          },
        },
      },
    },
    plugins: [
      twoFactor({
        issuer: 'BillJack',
        skipVerificationOnEnable: false,
        // Sign-in waits at most 10 minutes for the second factor.
        twoFactorCookieMaxAge: 10 * 60,
        accountLockout: { enabled: true, maxFailedAttempts: 10, durationSeconds: 15 * 60 },
        backupCodeOptions: {
          amount: 10,
          length: 10,
          storeBackupCodes: {
            // Store keyed hashes only; already hashed entries (after a code was used) stay.
            encrypt: (json) => {
              const codes = JSON.parse(json) as unknown;
              if (!Array.isArray(codes)) throw new Error('unexpected recovery code list');
              return Promise.resolve(
                JSON.stringify(
                  codes.map((code) => {
                    const text = String(code);
                    return HASHED_CODE.test(text) ? text : hashCode(text);
                  }),
                ),
              );
            },
            decrypt: (stored) => Promise.resolve(stored),
          },
        },
      }),
    ],
  });
}

export type BetterAuthInstance = ReturnType<typeof createBetterAuth>;
