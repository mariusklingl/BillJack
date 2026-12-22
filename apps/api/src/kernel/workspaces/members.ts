// Members and invitations of the current workspace (`ctx.workspaceId`). Runs inside the unit of
// work of a `manage` route; identity tables carry no row-level security, so every query here
// filters by `ctx.workspaceId` itself.
//
// Rule: a workspace always keeps at least one owner. Role changes and removals lock the
// workspace row first, so two concurrent requests cannot both take away "the other" owner.
import {
  invitationSchema,
  kernelEvents,
  memberSchema,
  membersResponseSchema,
  type Invitation,
  type WorkspaceRole,
} from '@billjack/contracts';
import { schema, uuidv7, type DbOrTx, type Tx } from '@billjack/db';
import { and, asc, eq, gt, isNull, sql } from 'drizzle-orm';
import type { z } from 'zod';
import { initialsOf, keepSessionActivity } from '../auth/accounts.ts';
import type { Ctx } from '../contract.ts';
import { runtimeOf } from '../ctx/unit-of-work.ts';
import { conflict, notFound } from '../errors.ts';
import { enqueueSystemMail } from '../mailer/mail-job.ts';
import { invitationMail } from '../mailer/templates.ts';
import type { KernelRuntime } from '../runtime.ts';
import { acceptUrlFor, createInvitationToken, INVITATION_TTL_MS } from './invitation-token.ts';

export const ROLE_LABELS: Record<WorkspaceRole, string> = {
  owner: 'Inhaber',
  member: 'Mitglied',
  readonly: 'Nur lesen',
};

async function lockWorkspace(db: DbOrTx, workspaceId: string): Promise<void> {
  await db.execute(sql`select id from ${schema.workspaces} where id = ${workspaceId} for update`);
}

async function userName(db: DbOrTx, userId: string): Promise<string> {
  const [user] = await db
    .select({ name: schema.users.name })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  return user?.name ?? '';
}

export async function listMembers(ctx: Ctx): Promise<z.infer<typeof membersResponseSchema>> {
  const members = await ctx.db
    .select({
      userId: schema.users.id,
      name: schema.users.name,
      email: schema.users.email,
      initials: schema.users.initials,
      role: schema.workspaceMembers.role,
      joinedAt: schema.workspaceMembers.createdAt,
      twoFactorEnabled: schema.users.twoFactorEnabled,
    })
    .from(schema.workspaceMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaceMembers.userId))
    .where(eq(schema.workspaceMembers.workspaceId, ctx.workspaceId))
    .orderBy(asc(schema.users.name), asc(schema.users.id));
  const invitations = await openInvitations(ctx.db, ctx.workspaceId, ctx.clock.now());
  return membersResponseSchema.parse({
    members: members.map((m) =>
      memberSchema.parse({
        ...m,
        initials: m.initials || initialsOf(m.name),
        joinedAt: m.joinedAt.toISOString(),
      }),
    ),
    invitations,
  });
}

async function openInvitations(db: DbOrTx, workspaceId: string, now: Date): Promise<Invitation[]> {
  const table = schema.workspaceInvitations;
  const rows = await db
    .select({ invitation: table, invitedByName: schema.users.name })
    .from(table)
    .innerJoin(schema.users, eq(schema.users.id, table.invitedBy))
    .where(
      and(
        eq(table.workspaceId, workspaceId),
        isNull(table.acceptedAt),
        isNull(table.revokedAt),
        gt(table.expiresAt, now),
      ),
    )
    .orderBy(asc(table.createdAt));
  return rows.map(({ invitation, invitedByName }) => toInvitation(invitation, invitedByName));
}

function toInvitation(
  row: typeof schema.workspaceInvitations.$inferSelect,
  invitedByName: string,
): Invitation {
  return invitationSchema.parse({
    id: row.id,
    email: row.email,
    role: row.role,
    invitedByName,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
  });
}

export interface CreatedInvitation {
  readonly invitation: Invitation;
  readonly acceptUrl: string;
}

/**
 * Writes an invitation (older open invitations of the same address are revoked) and enqueues
 * the mail. Shared by "invite member" and the instance administration's "create workspace".
 */
export async function insertInvitation(
  runtime: KernelRuntime,
  db: Tx,
  input: {
    readonly workspaceId: string;
    readonly email: string;
    readonly role: WorkspaceRole;
    readonly invitedBy: string;
    readonly requestId: string;
    readonly publicOrigin: string;
    readonly now: Date;
  },
): Promise<CreatedInvitation & { readonly revokedIds: readonly string[] }> {
  const table = schema.workspaceInvitations;
  const email = input.email.trim().toLowerCase();
  const revoked = await db
    .update(table)
    .set({ revokedAt: input.now })
    .where(
      and(
        eq(table.workspaceId, input.workspaceId),
        eq(table.email, email),
        isNull(table.acceptedAt),
        isNull(table.revokedAt),
      ),
    )
    .returning({ id: table.id });
  const { token, tokenHash } = createInvitationToken();
  const [row] = await db
    .insert(table)
    .values({
      id: uuidv7(input.now.getTime()),
      workspaceId: input.workspaceId,
      email,
      role: input.role,
      tokenHash,
      expiresAt: new Date(input.now.getTime() + INVITATION_TTL_MS),
      invitedBy: input.invitedBy,
      createdAt: input.now,
    })
    .returning();
  if (!row) throw new Error('invitation was not written');
  const [workspace] = await db
    .select({ name: schema.workspaces.name })
    .from(schema.workspaces)
    .where(eq(schema.workspaces.id, input.workspaceId))
    .limit(1);
  const invitedByName = await userName(db, input.invitedBy);
  const acceptUrl = acceptUrlFor(input.publicOrigin, token);
  await enqueueSystemMail(
    runtime,
    db,
    input.requestId,
    invitationMail({
      to: email,
      workspaceName: workspace?.name ?? '',
      invitedByName,
      role: input.role,
      acceptUrl,
      expiresAt: row.expiresAt,
    }),
  );
  return {
    invitation: toInvitation(row, invitedByName),
    acceptUrl,
    revokedIds: revoked.map((r) => r.id),
  };
}

export async function inviteMember(
  ctx: Ctx,
  publicOrigin: string,
  input: { readonly email: string; readonly role: 'member' | 'readonly' },
): Promise<CreatedInvitation> {
  if (ctx.actor.kind !== 'user') throw new Error('Only people invite members');
  const email = input.email.trim().toLowerCase();
  const [existing] = await ctx.db
    .select({ userId: schema.users.id })
    .from(schema.workspaceMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaceMembers.userId))
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, ctx.workspaceId),
        sql`lower(${schema.users.email}) = ${email}`,
      ),
    )
    .limit(1);
  if (existing) throw conflict('ALREADY_MEMBER', 'This person is already a member');

  const created = await insertInvitation(runtimeOf(ctx), ctx.db, {
    workspaceId: ctx.workspaceId,
    email,
    role: input.role,
    invitedBy: ctx.actor.userId,
    requestId: ctx.requestId,
    publicOrigin,
    now: ctx.clock.now(),
  });
  for (const invitationId of created.revokedIds) {
    await ctx.emit(
      kernelEvents.InvitationRevoked,
      { invitationId },
      { entity: { type: 'workspace_invitation', id: invitationId }, summary: 'Einladung ersetzt' },
    );
  }
  await ctx.emit(
    kernelEvents.MemberInvited,
    { invitationId: created.invitation.id, role: input.role },
    {
      entity: { type: 'workspace_invitation', id: created.invitation.id },
      summary: `Einladung als ${ROLE_LABELS[input.role]} verschickt`,
    },
  );
  return { invitation: created.invitation, acceptUrl: created.acceptUrl };
}

export async function revokeInvitation(ctx: Ctx, invitationId: string): Promise<void> {
  const table = schema.workspaceInvitations;
  const revoked = await ctx.db
    .update(table)
    .set({ revokedAt: ctx.clock.now() })
    .where(
      and(
        eq(table.id, invitationId),
        eq(table.workspaceId, ctx.workspaceId),
        isNull(table.acceptedAt),
        isNull(table.revokedAt),
      ),
    )
    .returning({ id: table.id });
  if (revoked.length === 0) throw notFound('Invitation');
  await ctx.emit(
    kernelEvents.InvitationRevoked,
    { invitationId },
    { entity: { type: 'workspace_invitation', id: invitationId }, summary: 'Einladung widerrufen' },
  );
}

async function membership(
  db: DbOrTx,
  workspaceId: string,
  userId: string,
): Promise<{ role: WorkspaceRole; name: string } | null> {
  const [row] = await db
    .select({ role: schema.workspaceMembers.role, name: schema.users.name })
    .from(schema.workspaceMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaceMembers.userId))
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.userId, userId),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function ownerCount(db: DbOrTx, workspaceId: string): Promise<number> {
  const [row] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.workspaceMembers)
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, workspaceId),
        eq(schema.workspaceMembers.role, 'owner'),
      ),
    );
  return row?.count ?? 0;
}

function lastOwner(): never {
  throw conflict('LAST_OWNER', 'A workspace needs at least one owner');
}

export async function changeMemberRole(
  ctx: Ctx,
  userId: string,
  role: WorkspaceRole,
): Promise<z.infer<typeof memberSchema>> {
  await lockWorkspace(ctx.db, ctx.workspaceId);
  const current = await membership(ctx.db, ctx.workspaceId, userId);
  if (!current) throw notFound('Member');
  if (current.role !== role) {
    if (current.role === 'owner' && (await ownerCount(ctx.db, ctx.workspaceId)) <= 1) lastOwner();
    await ctx.db
      .update(schema.workspaceMembers)
      .set({ role, updatedAt: ctx.clock.now() })
      .where(
        and(
          eq(schema.workspaceMembers.workspaceId, ctx.workspaceId),
          eq(schema.workspaceMembers.userId, userId),
        ),
      );
    await ctx.emit(
      kernelEvents.MemberRoleChanged,
      { userId, from: current.role, to: role },
      {
        entity: { type: 'workspace_member', id: userId },
        summary: `Rolle von ${current.name}: ${ROLE_LABELS[current.role]} → ${ROLE_LABELS[role]}`,
        diff: { role: { from: current.role, to: role } },
      },
    );
  }
  const members = await listMembers(ctx);
  const member = members.members.find((m) => m.userId === userId);
  if (!member) throw notFound('Member');
  return member;
}

export async function removeMember(ctx: Ctx, userId: string): Promise<void> {
  await lockWorkspace(ctx.db, ctx.workspaceId);
  const current = await membership(ctx.db, ctx.workspaceId, userId);
  if (!current) throw notFound('Member');
  if (current.role === 'owner' && (await ownerCount(ctx.db, ctx.workspaceId)) <= 1) lastOwner();
  await ctx.db
    .delete(schema.workspaceMembers)
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, ctx.workspaceId),
        eq(schema.workspaceMembers.userId, userId),
      ),
    );
  // Sessions that worked in this workspace lose it; access() would refuse them anyway.
  await ctx.db
    .update(schema.sessions)
    .set({ activeWorkspaceId: null, updatedAt: keepSessionActivity })
    .where(
      and(
        eq(schema.sessions.userId, userId),
        eq(schema.sessions.activeWorkspaceId, ctx.workspaceId),
      ),
    );
  await ctx.emit(
    kernelEvents.MemberRemoved,
    { userId },
    { entity: { type: 'workspace_member', id: userId }, summary: `${current.name} entfernt` },
  );
}
