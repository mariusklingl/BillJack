// The signed-in person: who and where (`GET /session`), workspace switch, devices, sign-out
// everywhere, re-authentication, password and recovery codes. All routes need a session with a
// verified second factor (`access({ kind: 'session' })`); the sensitive ones additionally a
// re-authentication within REAUTH_MAX_AGE_MS (docs/security.md §3).
import {
  deviceSessionsResponseSchema,
  idSchema,
  sessionResponseSchema,
  switchWorkspaceRequestSchema,
  type SessionResponse,
  type WorkspaceRole,
} from '@billjack/contracts';
import { schema, type DbOrTx } from '@billjack/db';
import { and, asc, desc, eq, isNull } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { z } from 'zod';
import type { AppEnv, SessionCtx } from '../contract.ts';
import { notFound } from '../errors.ts';
import { access, reauthenticationRequired, REAUTH_MAX_AGE_MS } from '../http/access.ts';
import { validate } from '../http/validate.ts';
import { recordSecurityEvent } from '../security-events/security-events.ts';
import { cookiePrefix } from './better-auth.ts';
import { initialsOf, passwordHashOf } from './accounts.ts';
import {
  authErrorStatus,
  authHeaders,
  forwardCookies,
  invalidCredentials,
  type Identity,
} from './identity.ts';
import { codeKey, userKey } from './login-throttle.ts';
import { verifyPassword } from './passwords.ts';
import { originOf, withOrigin } from './request-origin.ts';
import {
  changePasswordRequestSchema,
  reauthRequestSchema,
  recoveryCodesResponseSchema,
  renewRecoveryCodesRequestSchema,
} from '@billjack/contracts';

/** `GET /session` for a user and the workspace of the session. */
export async function buildSessionResponse(
  db: DbOrTx,
  userId: string,
  activeWorkspaceId: string | null | undefined,
): Promise<SessionResponse> {
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, userId)).limit(1);
  if (!user) throw notFound('User');
  const memberships = await db
    .select({
      id: schema.workspaces.id,
      name: schema.workspaces.name,
      role: schema.workspaceMembers.role,
    })
    .from(schema.workspaceMembers)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, schema.workspaceMembers.workspaceId))
    .where(and(eq(schema.workspaceMembers.userId, userId), isNull(schema.workspaces.disabledAt)))
    .orderBy(asc(schema.workspaces.name), asc(schema.workspaces.id));
  const workspaces = memberships.map((m): { id: string; name: string; role: WorkspaceRole } => ({
    id: m.id,
    name: m.name,
    role: m.role,
  }));
  const active = workspaces.find((workspace) => workspace.id === activeWorkspaceId);
  return sessionResponseSchema.parse({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      initials: user.initials || initialsOf(user.name),
      locale: user.locale,
      isInstanceAdmin: user.isInstanceAdmin,
      twoFactorEnabled: user.twoFactorEnabled,
    },
    ...(active ? { activeWorkspace: active } : {}),
    workspaces,
  });
}

async function activeWorkspaceOf(db: DbOrTx, sessionId: string): Promise<string | null> {
  const [row] = await db
    .select({ activeWorkspaceId: schema.sessions.activeWorkspaceId })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, sessionId))
    .limit(1);
  return row?.activeWorkspaceId ?? null;
}

/** Sensitive session routes: password and second factor confirmed within the last minutes. */
async function assertFresh(identity: Identity, session: SessionCtx): Promise<void> {
  const [row] = await identity.runtime.db
    .select({ authenticatedAt: schema.sessions.authenticatedAt })
    .from(schema.sessions)
    .where(eq(schema.sessions.id, session.sessionId))
    .limit(1);
  const confirmedAt = row?.authenticatedAt?.getTime() ?? 0;
  if (identity.runtime.now().getTime() - confirmedAt > REAUTH_MAX_AGE_MS) {
    throw reauthenticationRequired();
  }
}

function expireSessionCookie(c: Context<AppEnv>, identity: Identity): void {
  const production = identity.settings.production;
  deleteCookie(c, `${cookiePrefix(production)}.session_token`, {
    path: '/',
    secure: production,
    httpOnly: true,
    sameSite: 'Strict',
    ...(production ? { prefix: undefined } : {}),
  });
}

export function createSessionRoutes(identity: Identity) {
  const { runtime } = identity;
  const db = runtime.db;

  return new Hono<AppEnv>()
    .get('/', access({ kind: 'session' }), async (c) => {
      const session = c.get('session');
      return c.json(
        await buildSessionResponse(
          db,
          session.userId,
          await activeWorkspaceOf(db, session.sessionId),
        ),
      );
    })
    .post(
      '/workspace',
      access({ kind: 'session' }),
      validate('json', switchWorkspaceRequestSchema),
      async (c) => {
        const session = c.get('session');
        const { workspaceId } = c.req.valid('json');
        const [membership] = await db
          .select({ workspaceId: schema.workspaceMembers.workspaceId })
          .from(schema.workspaceMembers)
          .innerJoin(
            schema.workspaces,
            eq(schema.workspaces.id, schema.workspaceMembers.workspaceId),
          )
          .where(
            and(
              eq(schema.workspaceMembers.workspaceId, workspaceId),
              eq(schema.workspaceMembers.userId, session.userId),
              isNull(schema.workspaces.disabledAt),
            ),
          )
          .limit(1);
        // Not a member, locked or unknown: all look the same (docs/security.md §4).
        if (!membership) throw notFound('Workspace');
        const previous = await activeWorkspaceOf(db, session.sessionId);
        await db.transaction(async (tx) => {
          await tx
            .update(schema.sessions)
            .set({ activeWorkspaceId: workspaceId, updatedAt: runtime.now() })
            .where(eq(schema.sessions.id, session.sessionId));
          await recordSecurityEvent(tx, originOf(c), runtime.now(), {
            kind: 'workspace.switched',
            userId: session.userId,
            workspaceId,
            details: { from: previous },
          });
        });
        return c.json(await buildSessionResponse(db, session.userId, workspaceId));
      },
    )
    .get('/devices', access({ kind: 'session' }), async (c) => {
      const session = c.get('session');
      const now = runtime.now().getTime();
      const rows = await db
        .select()
        .from(schema.sessions)
        .where(eq(schema.sessions.userId, session.userId))
        .orderBy(desc(schema.sessions.updatedAt));
      const items = rows
        .filter(
          (row) =>
            now - row.createdAt.getTime() < identity.settings.sessionMaxAgeMs &&
            now - row.updatedAt.getTime() < identity.settings.sessionIdleMs,
        )
        .map((row) => ({
          id: row.id,
          current: row.id === session.sessionId,
          createdAt: row.createdAt.toISOString(),
          lastSeenAt: row.updatedAt.toISOString(),
          ...(row.userAgent ? { userAgent: row.userAgent } : {}),
          ...(row.ipAddress ? { ipAddress: row.ipAddress } : {}),
        }));
      return c.json(deviceSessionsResponseSchema.parse({ items }));
    })
    .delete(
      '/devices/:id',
      access({ kind: 'session' }),
      validate('param', z.object({ id: idSchema })),
      async (c) => {
        const session = c.get('session');
        const { id } = c.req.valid('param');
        const deleted = await db
          .delete(schema.sessions)
          .where(and(eq(schema.sessions.id, id), eq(schema.sessions.userId, session.userId)))
          .returning({ id: schema.sessions.id });
        if (deleted.length === 0) throw notFound('Session');
        await recordSecurityEvent(db, originOf(c), runtime.now(), {
          kind: 'auth.sessions_revoked',
          userId: session.userId,
          details: { count: 1, current: id === session.sessionId },
        });
        if (id === session.sessionId) expireSessionCookie(c, identity);
        return c.body(null, 204);
      },
    )
    .post('/sign-out-everywhere', access({ kind: 'session' }), async (c) => {
      const session = c.get('session');
      const deleted = await db
        .delete(schema.sessions)
        .where(eq(schema.sessions.userId, session.userId))
        .returning({ id: schema.sessions.id });
      await recordSecurityEvent(db, originOf(c), runtime.now(), {
        kind: 'auth.sessions_revoked',
        userId: session.userId,
        details: { count: deleted.length, current: true },
      });
      expireSessionCookie(c, identity);
      return c.body(null, 204);
    })
    .post(
      '/reauth',
      access({ kind: 'session' }),
      validate('json', reauthRequestSchema),
      async (c) => {
        const session = c.get('session');
        const { password, code } = c.req.valid('json');
        const origin = originOf(c);
        const keys = [userKey(session.userId)];
        identity.throttle.assertAllowed(keys);
        const hash = await passwordHashOf(db, session.userId);
        let ok = hash !== null && (await verifyPassword(hash, password));
        if (ok) {
          try {
            await identity.auth.api.verifyTOTP({
              body: { code, trustDevice: false },
              headers: authHeaders(c, identity, ['session_token']),
            });
          } catch (error) {
            if (authErrorStatus(error) === undefined) throw error;
            ok = false;
          }
        }
        if (!ok) {
          identity.throttle.recordFailure(keys);
          await recordSecurityEvent(db, origin, runtime.now(), {
            kind: 'auth.reauthentication_failed',
            userId: session.userId,
          });
          throw invalidCredentials();
        }
        identity.throttle.reset(keys[0] ?? userKey(session.userId));
        await db.transaction(async (tx) => {
          await tx
            .update(schema.sessions)
            .set({ authenticatedAt: runtime.now(), updatedAt: runtime.now() })
            .where(eq(schema.sessions.id, session.sessionId));
          await recordSecurityEvent(tx, origin, runtime.now(), {
            kind: 'auth.reauthenticated',
            userId: session.userId,
          });
        });
        return c.body(null, 204);
      },
    )
    .post(
      '/password',
      access({ kind: 'session' }),
      validate('json', changePasswordRequestSchema),
      async (c) => {
        const session = c.get('session');
        await assertFresh(identity, session);
        const { currentPassword, newPassword } = c.req.valid('json');
        await identity.passwords.assertAcceptable(newPassword);
        const origin = originOf(c);
        const keys = [userKey(session.userId)];
        identity.throttle.assertAllowed(keys);
        let result;
        try {
          result = await withOrigin(origin, () =>
            identity.auth.api.changePassword({
              body: { currentPassword, newPassword, revokeOtherSessions: true },
              headers: authHeaders(c, identity, ['session_token']),
              returnHeaders: true,
            }),
          );
        } catch (error) {
          const status = authErrorStatus(error);
          if (status === undefined || status >= 500) throw error;
          identity.throttle.recordFailure(keys);
          throw invalidCredentials();
        }
        forwardCookies(c, result.headers);
        // Whoever guessed codes with the old password is out now; the code brake can end.
        identity.throttle.reset(codeKey(session.userId));
        await recordSecurityEvent(db, origin, runtime.now(), {
          kind: 'auth.password_changed',
          userId: session.userId,
        });
        return c.body(null, 204);
      },
    )
    .post(
      '/two-factor/recovery-codes',
      access({ kind: 'session' }),
      validate('json', renewRecoveryCodesRequestSchema),
      async (c) => {
        const session = c.get('session');
        await assertFresh(identity, session);
        let result;
        try {
          result = await identity.auth.api.generateBackupCodes({
            body: { password: c.req.valid('json').password },
            headers: authHeaders(c, identity, ['session_token']),
          });
        } catch (error) {
          const status = authErrorStatus(error);
          if (status === undefined || status >= 500) throw error;
          identity.throttle.recordFailure([userKey(session.userId)]);
          throw invalidCredentials();
        }
        await recordSecurityEvent(db, originOf(c), runtime.now(), {
          kind: 'auth.recovery_codes_renewed',
          userId: session.userId,
        });
        return c.json(recoveryCodesResponseSchema.parse({ recoveryCodes: result.backupCodes }));
      },
    );
}
