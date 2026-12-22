// System mail to a member of the current workspace: a message of the instance
// to a person – not correspondence of the workspace with its customers, so it does not use the
// workspace mailbox (`kernel/mail`) and stays out of the dispatch log. The recipient is looked
// up here by user ID and is always the sign-in address of a member; a module never sees or
// passes an address. A person who is locked, or no member of the workspace, gets nothing.
import type { WorkspaceRole } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, eq, isNull } from 'drizzle-orm';
import type { Ctx } from '../contract.ts';
import { runtimeOf } from '../ctx/unit-of-work.ts';
import { enqueueSystemMail } from './mail-job.ts';
import type { SystemMail } from './mailer.ts';

export interface MailableMember {
  readonly userId: string;
  readonly role: WorkspaceRole;
}

/** Why a mail to a member did not go out. Never carries an address or text of the mail. */
export type MemberMailFailure = 'not_configured' | 'not_a_member' | 'rejected';

export class MemberMailError extends Error {
  readonly reason: MemberMailFailure;

  constructor(reason: MemberMailFailure) {
    // The message names the reason only: errors of the mail server can quote the address.
    super(`Mail to a member failed: ${reason}`);
    this.name = 'MemberMailError';
    this.reason = reason;
  }
}

/** True when the instance has a mail server (system mail can leave the instance at all). */
export function systemMailConfigured(ctx: Ctx): boolean {
  return runtimeOf(ctx).systemMail.configured;
}

/** `PUBLIC_URL` of the instance, without a trailing slash: the base of links in a mail. */
export function instanceUrl(ctx: Ctx): string {
  return runtimeOf(ctx).systemMail.publicUrl.replace(/\/+$/, '');
}

/** The member's role, or `null` when the person is no member of this workspace or is locked. */
export async function findMailableMember(ctx: Ctx, userId: string): Promise<MailableMember | null> {
  const [row] = await ctx.db
    .select({ userId: schema.users.id, role: schema.workspaceMembers.role })
    .from(schema.workspaceMembers)
    .innerJoin(schema.users, eq(schema.users.id, schema.workspaceMembers.userId))
    .where(
      and(
        eq(schema.workspaceMembers.workspaceId, ctx.workspaceId),
        eq(schema.workspaceMembers.userId, userId),
        isNull(schema.users.disabledAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

async function addressOf(ctx: Ctx, userId: string): Promise<string> {
  const member = await findMailableMember(ctx, userId);
  if (!member) throw new MemberMailError('not_a_member');
  const [user] = await ctx.db
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(eq(schema.users.id, userId))
    .limit(1);
  if (!user) throw new MemberMailError('not_a_member');
  return user.email;
}

/**
 * Sends the mail now and says whether the mail server took it – for a job that records the
 * outcome (the worker holds the mail server). Throws `MemberMailError`.
 */
export async function deliverToMember(
  ctx: Ctx,
  userId: string,
  mail: Omit<SystemMail, 'to'>,
): Promise<void> {
  const { systemMail } = runtimeOf(ctx);
  if (!systemMail.configured) throw new MemberMailError('not_configured');
  const to = await addressOf(ctx, userId);
  try {
    await systemMail.mailer.send({ ...mail, to });
  } catch {
    throw new MemberMailError('rejected');
  }
}

/**
 * Puts the mail on the queue in this unit of work (no commit, no mail); the worker delivers it
 * with retries – for a request, which never talks to the mail server itself.
 */
export async function enqueueToMember(
  ctx: Ctx,
  userId: string,
  mail: Omit<SystemMail, 'to'>,
): Promise<void> {
  const runtime = runtimeOf(ctx);
  if (!runtime.systemMail.configured) throw new MemberMailError('not_configured');
  const to = await addressOf(ctx, userId);
  await enqueueSystemMail(runtime, ctx.db, ctx.requestId, { ...mail, to });
}
