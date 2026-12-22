// The `SessionResolver` of the request pipeline, backed by better-auth.
//
// better-auth checks the signed cookie and finds the session; the kernel then reads its own
// columns and enforces what better-auth does not know about:
//   - idle timeout (default 12 h) and absolute lifetime (default 14 days), on the kernel clock,
//   - locked accounts,
//   - "second factor verified" = the session has `authenticated_at` AND the account has TOTP.
// Expired sessions are deleted. Activity (`updated_at`, shown as "last seen") is written at
// most once a minute per session.
import { schema, type Database } from '@billjack/db';
import { eq } from 'drizzle-orm';
import type { Now } from '../clock.ts';
import type { ResolvedSession, SessionResolver } from '../contract.ts';
import type { Logger } from '../logger.ts';
import type { AuthSettings, BetterAuthInstance } from './better-auth.ts';

const TOUCH_INTERVAL_MS = 60_000;

/** Everything the identity routes need to know about the session of a request. */
export interface SessionDetails extends ResolvedSession {
  readonly email: string;
  readonly twoFactorEnabled: boolean;
  readonly createdAt: Date;
}

export interface AuthSessionResolver extends SessionResolver {
  /** Like `resolve`, but also returns sessions whose second factor is still missing. */
  details(request: Request): Promise<SessionDetails | null>;
}

export function createAuthSessionResolver(deps: {
  readonly auth: BetterAuthInstance;
  readonly db: Database;
  readonly now: Now;
  readonly logger: Logger;
  readonly settings: Pick<AuthSettings, 'sessionIdleMs' | 'sessionMaxAgeMs'>;
}): AuthSessionResolver {
  async function details(request: Request): Promise<SessionDetails | null> {
    const cookie = request.headers.get('cookie');
    if (!cookie) return null;
    let sessionId: string;
    try {
      const found = await deps.auth.api.getSession({
        headers: new Headers({ cookie }),
        query: { disableRefresh: true, disableCookieCache: true },
      });
      if (!found) return null;
      sessionId = found.session.id;
    } catch (error) {
      // A malformed cookie is "not signed in", never a server error.
      deps.logger.debug('session lookup failed', { error });
      return null;
    }

    const [row] = await deps.db
      .select({
        sessionId: schema.sessions.id,
        userId: schema.sessions.userId,
        createdAt: schema.sessions.createdAt,
        updatedAt: schema.sessions.updatedAt,
        authenticatedAt: schema.sessions.authenticatedAt,
        activeWorkspaceId: schema.sessions.activeWorkspaceId,
        email: schema.users.email,
        isInstanceAdmin: schema.users.isInstanceAdmin,
        twoFactorEnabled: schema.users.twoFactorEnabled,
        disabledAt: schema.users.disabledAt,
      })
      .from(schema.sessions)
      .innerJoin(schema.users, eq(schema.users.id, schema.sessions.userId))
      .where(eq(schema.sessions.id, sessionId))
      .limit(1);
    if (!row) return null;

    const now = deps.now().getTime();
    const expired =
      now - row.createdAt.getTime() >= deps.settings.sessionMaxAgeMs ||
      now - row.updatedAt.getTime() >= deps.settings.sessionIdleMs;
    if (expired || row.disabledAt !== null) {
      await deps.db.delete(schema.sessions).where(eq(schema.sessions.id, row.sessionId));
      return null;
    }
    if (now - row.updatedAt.getTime() >= TOUCH_INTERVAL_MS) {
      await deps.db
        .update(schema.sessions)
        .set({ updatedAt: new Date(now) })
        .where(eq(schema.sessions.id, row.sessionId));
    }

    return {
      userId: row.userId,
      sessionId: row.sessionId,
      isInstanceAdmin: row.isInstanceAdmin,
      twoFactorVerified: row.twoFactorEnabled && row.authenticatedAt !== null,
      activeWorkspaceId: row.activeWorkspaceId ?? undefined,
      // Without a verified second factor there is no "last authentication" to speak of.
      authenticatedAt: row.authenticatedAt ?? new Date(0),
      email: row.email,
      twoFactorEnabled: row.twoFactorEnabled,
      createdAt: row.createdAt,
    };
  }

  return {
    details,
    resolve: async (request) => {
      const session = await details(request);
      if (!session) return null;
      const {
        email: _email,
        twoFactorEnabled: _enabled,
        createdAt: _created,
        ...resolved
      } = session;
      return resolved;
    },
  };
}
