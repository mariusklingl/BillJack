// Instance administration (docs/security.md §4): workspaces and users of the instance –
// create, lock, unlock – WITHOUT any view into business data.
//
// The services take the `SessionCtx` of an instance admin and never open a workspace unit of
// work (`Ctx`). Writes run in the kernel's system scope: there row-level security hides every
// business table, and only the kernel tables meant for it (outbox) accept rows.
import {
  instanceOverviewResponseSchema,
  kernelEvents,
  type WorkspaceRole,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, asc, count, eq, isNull, ne, sql } from 'drizzle-orm';
import type { z } from 'zod';
import apiPackage from '../../../package.json' with { type: 'json' };
import { keepSessionActivity } from '../auth/accounts.ts';
import type { SessionCtx } from '../contract.ts';
import { runAsSystem } from '../ctx/unit-of-work.ts';
import { conflict, notFound } from '../errors.ts';
import { writeOutboxEvent, type EmitContext } from '../events/outbox.ts';
import type { KernelRuntime } from '../runtime.ts';
import { recordSecurityEvent, type RequestOrigin } from '../security-events/security-events.ts';
import { insertInvitation, ROLE_LABELS } from '../workspaces/members.ts';

/** The version of this build: the one version of the project (scripts/version.mjs). */
export const INSTANCE_VERSION: string = apiPackage.version;

const ADMIN_LOCK = sql`select pg_advisory_xact_lock(hashtext('billjack.kernel.instance_admins'))`;

type Overview = z.infer<typeof instanceOverviewResponseSchema>;

export async function instanceOverview(
  runtime: KernelRuntime,
  _session: SessionCtx,
): Promise<Overview> {
  const db = runtime.db;
  const memberCount = count(schema.workspaceMembers.userId);
  const workspaces = await db
    .select({
      id: schema.workspaces.id,
      name: schema.workspaces.name,
      createdAt: schema.workspaces.createdAt,
      disabledAt: schema.workspaces.disabledAt,
      memberCount,
    })
    .from(schema.workspaces)
    .leftJoin(
      schema.workspaceMembers,
      eq(schema.workspaceMembers.workspaceId, schema.workspaces.id),
    )
    .groupBy(schema.workspaces.id)
    .orderBy(asc(schema.workspaces.name), asc(schema.workspaces.id));
  const users = await db
    .select({
      id: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      isInstanceAdmin: schema.users.isInstanceAdmin,
      twoFactorEnabled: schema.users.twoFactorEnabled,
      createdAt: schema.users.createdAt,
      disabledAt: schema.users.disabledAt,
      workspaceCount: count(schema.workspaceMembers.workspaceId),
    })
    .from(schema.users)
    .leftJoin(schema.workspaceMembers, eq(schema.workspaceMembers.userId, schema.users.id))
    .groupBy(schema.users.id)
    .orderBy(asc(schema.users.name), asc(schema.users.id));
  return instanceOverviewResponseSchema.parse({
    version: INSTANCE_VERSION,
    workspaces: workspaces.map((w) => ({
      id: w.id,
      name: w.name,
      memberCount: w.memberCount,
      createdAt: w.createdAt.toISOString(),
      ...(w.disabledAt ? { disabledAt: w.disabledAt.toISOString() } : {}),
    })),
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      isInstanceAdmin: u.isInstanceAdmin,
      twoFactorEnabled: u.twoFactorEnabled,
      workspaceCount: u.workspaceCount,
      createdAt: u.createdAt.toISOString(),
      ...(u.disabledAt ? { disabledAt: u.disabledAt.toISOString() } : {}),
    })),
  });
}

function emitContext(session: SessionCtx, workspaceId: string): EmitContext {
  return {
    workspaceId,
    actor: { kind: 'user', userId: session.userId, sessionId: session.sessionId },
    requestId: session.requestId,
    clock: session.clock,
  };
}

/** Creates a workspace and invites its first owner (the only way an owner is invited). */
export async function createWorkspace(
  runtime: KernelRuntime,
  session: SessionCtx,
  origin: RequestOrigin,
  publicOrigin: string,
  input: { readonly name: string; readonly ownerEmail: string },
) {
  return runAsSystem(runtime, session.requestId, async (unit) => {
    const now = session.clock.now();
    const workspaceId = uuidv7(now.getTime());
    await unit.db
      .insert(schema.workspaces)
      .values({ id: workspaceId, name: input.name, createdAt: now, updatedAt: now });
    const role: WorkspaceRole = 'owner';
    const created = await insertInvitation(runtime, unit.db, {
      workspaceId,
      email: input.ownerEmail,
      role,
      invitedBy: session.userId,
      requestId: session.requestId,
      publicOrigin,
      now,
    });
    const context = emitContext(session, workspaceId);
    await writeOutboxEvent(
      unit.db,
      context,
      kernelEvents.WorkspaceCreated,
      { workspaceId },
      {
        entity: { type: 'workspace', id: workspaceId },
        summary: `Arbeitsbereich „${input.name}“ angelegt`,
      },
    );
    await writeOutboxEvent(
      unit.db,
      context,
      kernelEvents.MemberInvited,
      { invitationId: created.invitation.id, role },
      {
        entity: { type: 'workspace_invitation', id: created.invitation.id },
        summary: `Einladung als ${ROLE_LABELS[role]} verschickt`,
      },
    );
    await recordSecurityEvent(unit.db, origin, now, {
      kind: 'instance.workspace_created',
      userId: session.userId,
      workspaceId,
    });
    return {
      workspace: {
        id: workspaceId,
        name: input.name,
        memberCount: 0,
        createdAt: now.toISOString(),
      },
      invitation: created.invitation,
      acceptUrl: created.acceptUrl,
    };
  });
}

/** Locks or unlocks an account. Locking ends all of its sessions at once. */
export async function setUserDisabled(
  runtime: KernelRuntime,
  session: SessionCtx,
  origin: RequestOrigin,
  userId: string,
  disabled: boolean,
): Promise<void> {
  await runtime.db.transaction(async (tx) => {
    await tx.execute(ADMIN_LOCK);
    const [user] = await tx
      .select({ id: schema.users.id, isInstanceAdmin: schema.users.isInstanceAdmin })
      .from(schema.users)
      .where(eq(schema.users.id, userId))
      .limit(1);
    if (!user) throw notFound('User');
    const now = session.clock.now();
    if (disabled && user.isInstanceAdmin) {
      const [others] = await tx
        .select({ n: count() })
        .from(schema.users)
        .where(
          and(
            eq(schema.users.isInstanceAdmin, true),
            isNull(schema.users.disabledAt),
            ne(schema.users.id, userId),
          ),
        );
      if ((others?.n ?? 0) === 0) {
        throw conflict('LAST_INSTANCE_ADMIN', 'The last instance administrator cannot be locked');
      }
    }
    await tx
      .update(schema.users)
      .set({ disabledAt: disabled ? now : null, updatedAt: now })
      .where(eq(schema.users.id, userId));
    if (disabled) await tx.delete(schema.sessions).where(eq(schema.sessions.userId, userId));
    await recordSecurityEvent(tx, origin, now, {
      kind: disabled ? 'instance.user_disabled' : 'instance.user_enabled',
      userId: session.userId,
      details: { targetUserId: userId },
    });
  });
}

/** Locks or unlocks a workspace. Sessions working in it lose it as their active workspace. */
export async function setWorkspaceDisabled(
  runtime: KernelRuntime,
  session: SessionCtx,
  origin: RequestOrigin,
  workspaceId: string,
  disabled: boolean,
): Promise<void> {
  await runtime.db.transaction(async (tx) => {
    const now = session.clock.now();
    const updated = await tx
      .update(schema.workspaces)
      .set({ disabledAt: disabled ? now : null, updatedAt: now })
      .where(eq(schema.workspaces.id, workspaceId))
      .returning({ id: schema.workspaces.id });
    if (updated.length === 0) throw notFound('Workspace');
    if (disabled) {
      await tx
        .update(schema.sessions)
        .set({ activeWorkspaceId: null, updatedAt: keepSessionActivity })
        .where(eq(schema.sessions.activeWorkspaceId, workspaceId));
    }
    await recordSecurityEvent(tx, origin, now, {
      kind: disabled ? 'instance.workspace_disabled' : 'instance.workspace_enabled',
      userId: session.userId,
      workspaceId,
    });
  });
}
