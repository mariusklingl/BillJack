// The only place with database access of the delivery module. Every query filters by the
// workspace of the context; row-level security is the second line, the guards of 0016_mail_guards
// the third (a sent or failed message never changes).
import type { MailArchiveState, MailEntityType, MailFailureKind } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, notExists, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Ctx } from '../../kernel/index.ts';

const { mailAccounts, mailMessages, users } = schema;

export type AccountRow = typeof mailAccounts.$inferSelect;
export type MessageRow = typeof mailMessages.$inferSelect;
export type MessageWithAuthor = MessageRow & { readonly createdByName: string | null };

export type AccountValues = Omit<
  typeof mailAccounts.$inferInsert,
  'id' | 'workspaceId' | 'isDefault' | 'createdAt' | 'updatedAt'
>;

export type MessageInsert = Omit<
  typeof mailMessages.$inferInsert,
  'workspaceId' | 'createdBy' | 'createdAt' | 'updatedAt' | 'status' | 'attempts'
>;

const actorId = (ctx: Ctx): string | null => (ctx.actor.kind === 'job' ? null : ctx.actor.userId);

const accountIs = (ctx: Ctx, id: string): SQL | undefined =>
  and(eq(mailAccounts.workspaceId, ctx.workspaceId), eq(mailAccounts.id, id));
const messageIs = (ctx: Ctx, id: string): SQL | undefined =>
  and(eq(mailMessages.workspaceId, ctx.workspaceId), eq(mailMessages.id, id));

// ── mailbox ────────────────────────────────────────────────────────────────────────────────

/** The mailbox the interface maintains; with `lock`, held `FOR UPDATE`. */
export async function findDefaultAccount(
  ctx: Ctx,
  options: { lock?: boolean } = {},
): Promise<AccountRow | null> {
  const query = ctx.db
    .select()
    .from(mailAccounts)
    .where(and(eq(mailAccounts.workspaceId, ctx.workspaceId), eq(mailAccounts.isDefault, true)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function findAccount(ctx: Ctx, id: string): Promise<AccountRow | null> {
  const [row] = await ctx.db.select().from(mailAccounts).where(accountIs(ctx, id)).limit(1);
  return row ?? null;
}

/**
 * Creates the default mailbox, or – when another request created it in the meantime – does
 * nothing (the partial unique index decides). Returns the new ID or `null`.
 */
export async function insertDefaultAccount(
  ctx: Ctx,
  values: AccountValues,
): Promise<string | null> {
  const [row] = await ctx.db
    .insert(mailAccounts)
    .values({ ...values, workspaceId: ctx.workspaceId, isDefault: true })
    .onConflictDoNothing()
    .returning({ id: mailAccounts.id });
  return row?.id ?? null;
}

export async function updateAccount(
  ctx: Ctx,
  id: string,
  values: Partial<AccountValues>,
): Promise<void> {
  await ctx.db.update(mailAccounts).set(values).where(accountIs(ctx, id));
}

export async function setVerifiedAt(ctx: Ctx, id: string, at: Date | null): Promise<void> {
  await ctx.db.update(mailAccounts).set({ verifiedAt: at }).where(accountIs(ctx, id));
}

// ── messages ───────────────────────────────────────────────────────────────────────────────

export async function insertMessage(ctx: Ctx, values: MessageInsert): Promise<void> {
  await ctx.db.insert(mailMessages).values({
    ...values,
    workspaceId: ctx.workspaceId,
    createdBy: actorId(ctx),
  });
}

/** The message; with `lock`, held `FOR UPDATE` (one delivery at a time). */
export async function findMessage(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<MessageRow | null> {
  const query = ctx.db.select().from(mailMessages).where(messageIs(ctx, id)).limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

const withAuthor = {
  message: mailMessages,
  createdByName: users.name,
};

export async function findMessageWithAuthor(
  ctx: Ctx,
  id: string,
): Promise<MessageWithAuthor | null> {
  const [row] = await ctx.db
    .select(withAuthor)
    .from(mailMessages)
    .leftJoin(users, eq(users.id, mailMessages.createdBy))
    .where(messageIs(ctx, id))
    .limit(1);
  return row ? { ...row.message, createdByName: row.createdByName } : null;
}

/** Every message of a document, newest first. */
export async function listMessages(
  ctx: Ctx,
  entityType: MailEntityType,
  entityId: string,
): Promise<MessageWithAuthor[]> {
  const rows = await ctx.db
    .select(withAuthor)
    .from(mailMessages)
    .leftJoin(users, eq(users.id, mailMessages.createdBy))
    .where(
      and(
        eq(mailMessages.workspaceId, ctx.workspaceId),
        eq(mailMessages.entityType, entityType),
        eq(mailMessages.entityId, entityId),
      ),
    )
    .orderBy(desc(mailMessages.createdAt), desc(mailMessages.id));
  return rows.map((row) => ({ ...row.message, createdByName: row.createdByName }));
}

/**
 * Messages that gave up (`failed`) and were not sent again since, newest first – what needs a
 * person (worklist).
 */
export async function listFailedWithoutResend(
  ctx: Ctx,
  limit: number,
): Promise<Pick<MessageRow, 'id' | 'entityType' | 'entityId' | 'failedAt'>[]> {
  const later = alias(mailMessages, 'later_message');
  return ctx.db
    .select({
      id: mailMessages.id,
      entityType: mailMessages.entityType,
      entityId: mailMessages.entityId,
      failedAt: mailMessages.failedAt,
    })
    .from(mailMessages)
    .where(
      and(
        eq(mailMessages.workspaceId, ctx.workspaceId),
        eq(mailMessages.status, 'failed'),
        notExists(
          ctx.db
            .select({ one: later.id })
            .from(later)
            .where(
              and(eq(later.workspaceId, ctx.workspaceId), eq(later.resendOfId, mailMessages.id)),
            ),
        ),
      ),
    )
    .orderBy(desc(mailMessages.failedAt), desc(mailMessages.id))
    .limit(limit);
}

/** Oldest first – for tests and the worker's view of what is still waiting. */
export async function listQueuedIds(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: mailMessages.id })
    .from(mailMessages)
    .where(and(eq(mailMessages.workspaceId, ctx.workspaceId), eq(mailMessages.status, 'queued')))
    .orderBy(asc(mailMessages.createdAt), asc(mailMessages.id));
  return rows.map((row) => row.id);
}

export async function markSent(
  ctx: Ctx,
  id: string,
  values: { attempts: number; sentAt: Date; archive: MailArchiveState; retainUntil: string },
): Promise<void> {
  await ctx.db
    .update(mailMessages)
    .set({
      status: 'sent',
      attempts: values.attempts,
      sentAt: values.sentAt,
      archiveState: values.archive,
      retainUntil: values.retainUntil,
      nextAttemptAt: null,
    })
    .where(messageIs(ctx, id));
}

export async function markFailed(
  ctx: Ctx,
  id: string,
  values: { attempts: number; failedAt: Date; kind: MailFailureKind; detail: string | null },
): Promise<void> {
  await ctx.db
    .update(mailMessages)
    .set({
      status: 'failed',
      attempts: values.attempts,
      failedAt: values.failedAt,
      lastFailureKind: values.kind,
      lastFailureDetail: values.detail,
      nextAttemptAt: null,
    })
    .where(messageIs(ctx, id));
}

export async function scheduleRetry(
  ctx: Ctx,
  id: string,
  values: { attempts: number; nextAttemptAt: Date; kind: MailFailureKind; detail: string | null },
): Promise<void> {
  await ctx.db
    .update(mailMessages)
    .set({
      attempts: values.attempts,
      nextAttemptAt: values.nextAttemptAt,
      lastFailureKind: values.kind,
      lastFailureDetail: values.detail,
    })
    .where(messageIs(ctx, id));
}
