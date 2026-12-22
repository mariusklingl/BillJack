// The invited person's side: preview the invitation, accept it with a new account, or join with
// the account they already have. An invitation that is unknown, expired, revoked, already used,
// for a locked workspace or for another address is rejected with the same 404 – the answer
// never says why.
import { kernelEvents, type WorkspaceRole } from '@billjack/contracts';
import { schema, type DbOrTx } from '@billjack/db';
import { and, eq, gt, isNull, sql } from 'drizzle-orm';
import { accountExists, createAccount } from '../auth/accounts.ts';
import { hashPassword } from '../auth/passwords.ts';
import { clockFor } from '../clock.ts';
import { runInWorkspace } from '../ctx/unit-of-work.ts';
import { notFound } from '../errors.ts';
import type { KernelRuntime } from '../runtime.ts';
import { recordSecurityEvent, type RequestOrigin } from '../security-events/security-events.ts';
import { hashInvitationToken, isWellFormedToken } from './invitation-token.ts';
import { ROLE_LABELS } from './members.ts';

export const invitationInvalid = () => notFound('Invitation');

interface ValidInvitation {
  readonly id: string;
  readonly workspaceId: string;
  readonly workspaceName: string;
  readonly timezone: string;
  readonly email: string;
  readonly role: WorkspaceRole;
}

async function findValid(
  db: DbOrTx,
  token: string,
  now: Date,
  lock: boolean,
): Promise<ValidInvitation | null> {
  if (!isWellFormedToken(token)) return null;
  const table = schema.workspaceInvitations;
  const query = db
    .select({
      id: table.id,
      workspaceId: table.workspaceId,
      workspaceName: schema.workspaces.name,
      timezone: schema.workspaces.timezone,
      email: table.email,
      role: table.role,
    })
    .from(table)
    .innerJoin(schema.workspaces, eq(schema.workspaces.id, table.workspaceId))
    .where(
      and(
        eq(table.tokenHash, hashInvitationToken(token)),
        isNull(table.acceptedAt),
        isNull(table.revokedAt),
        gt(table.expiresAt, now),
        isNull(schema.workspaces.disabledAt),
      ),
    )
    .limit(1);
  const [row] = lock ? await query.for('update', { of: table }) : await query;
  return row ?? null;
}

export async function previewInvitation(
  runtime: KernelRuntime,
  token: string,
): Promise<{ workspaceName: string; email: string; role: WorkspaceRole; accountExists: boolean }> {
  const invitation = await findValid(runtime.db, token, runtime.now(), false);
  if (!invitation) throw invitationInvalid();
  return {
    workspaceName: invitation.workspaceName,
    email: invitation.email,
    role: invitation.role,
    accountExists: await accountExists(runtime.db, invitation.email),
  };
}

/**
 * Locks the invitation, re-checks it and lets `fn` add the member – all in one unit of work of
 * the invitation's workspace, which also carries the `workspace.member_joined` event.
 */
async function redeem(
  runtime: KernelRuntime,
  origin: RequestOrigin,
  token: string,
  fn: (db: DbOrTx, invitation: ValidInvitation, now: Date) => Promise<string>,
): Promise<{ userId: string; workspaceId: string; email: string }> {
  const peek = await findValid(runtime.db, token, runtime.now(), false);
  if (!peek) throw invitationInvalid();
  return runInWorkspace(
    runtime,
    {
      workspaceId: peek.workspaceId,
      actor: { kind: 'job', name: 'kernel.invitation' },
      role: 'owner',
      requestId: origin.requestId,
      clock: clockFor(peek.timezone, runtime.now),
    },
    async (ctx) => {
      const now = ctx.clock.now();
      const invitation = await findValid(ctx.db, token, now, true);
      if (!invitation || invitation.workspaceId !== peek.workspaceId) throw invitationInvalid();
      const userId = await fn(ctx.db, invitation, now);
      await ctx.db.insert(schema.workspaceMembers).values({
        workspaceId: invitation.workspaceId,
        userId,
        role: invitation.role,
        createdAt: now,
        updatedAt: now,
      });
      await ctx.db
        .update(schema.workspaceInvitations)
        .set({ acceptedAt: now })
        .where(eq(schema.workspaceInvitations.id, invitation.id));
      const [user] = await ctx.db
        .select({ name: schema.users.name })
        .from(schema.users)
        .where(eq(schema.users.id, userId))
        .limit(1);
      await ctx.emit(
        kernelEvents.MemberJoined,
        { userId, role: invitation.role, invitationId: invitation.id },
        {
          entity: { type: 'workspace_member', id: userId },
          summary: `${user?.name ?? ''} ist beigetreten (${ROLE_LABELS[invitation.role]})`,
        },
      );
      await recordSecurityEvent(ctx.db, origin, now, {
        kind: 'invitation.accepted',
        userId,
        workspaceId: invitation.workspaceId,
      });
      return { userId, workspaceId: invitation.workspaceId, email: invitation.email };
    },
  );
}

/** Accepts with a new account. The password policy was checked by the caller. */
export async function acceptWithNewAccount(
  runtime: KernelRuntime,
  origin: RequestOrigin,
  token: string,
  input: { readonly name: string; readonly password: string },
): Promise<{ userId: string; workspaceId: string; email: string }> {
  const passwordHash = await hashPassword(input.password);
  return redeem(runtime, origin, token, async (db, invitation, now) => {
    // An address with an account must sign in and join instead.
    if (await accountExists(db, invitation.email)) throw invitationInvalid();
    return createAccount(
      db,
      { name: input.name, email: invitation.email, passwordHash, isInstanceAdmin: false },
      now,
    );
  });
}

/** Joins with the account of the signed-in person – only if the invitation is for their address. */
export async function joinWithAccount(
  runtime: KernelRuntime,
  origin: RequestOrigin,
  token: string,
  userId: string,
): Promise<{ userId: string; workspaceId: string; email: string }> {
  return redeem(runtime, origin, token, async (db, invitation) => {
    const [user] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(
        and(eq(schema.users.id, userId), sql`lower(${schema.users.email}) = ${invitation.email}`),
      )
      .limit(1);
    if (!user) throw invitationInvalid();
    const [member] = await db
      .select({ userId: schema.workspaceMembers.userId })
      .from(schema.workspaceMembers)
      .where(
        and(
          eq(schema.workspaceMembers.workspaceId, invitation.workspaceId),
          eq(schema.workspaceMembers.userId, userId),
        ),
      )
      .limit(1);
    if (member) throw invitationInvalid();
    return user.id;
  });
}
