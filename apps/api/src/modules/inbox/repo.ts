// The only place with database access of the inbox module. Every query filters by the workspace
// of the context; row-level security is the second line, the guards of the migration
// `inbox_guards` the third (a mail read never changes, an attachment only moves on in its state).
import type {
  EInvoiceReadFinding,
  EInvoiceSyntax,
  InboxAiReading,
  InboxItemState,
  InboxItemView,
  InboxSenderFilter,
  InboxSkipReason,
  MailFailureKind,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import {
  and,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
  or,
  type SQL,
} from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { inboundMailboxes, inboundFolderCursors, inboundMessages, inboundAttachments } = schema;

export type MailboxRow = typeof inboundMailboxes.$inferSelect;
export type CursorRow = typeof inboundFolderCursors.$inferSelect;
export type MessageRow = typeof inboundMessages.$inferSelect;
export type AttachmentRow = typeof inboundAttachments.$inferSelect;
export type ItemRow = { readonly attachment: AttachmentRow; readonly message: MessageRow };

// ── mailbox ────────────────────────────────────────────────────────────────────────────────

/** The inbox of the mail account; with `lock`, held `FOR UPDATE`. */
export async function findMailbox(
  ctx: Ctx,
  accountId: string,
  options: { lock?: boolean } = {},
): Promise<MailboxRow | null> {
  const query = ctx.db
    .select()
    .from(inboundMailboxes)
    .where(
      and(
        eq(inboundMailboxes.workspaceId, ctx.workspaceId),
        eq(inboundMailboxes.accountId, accountId),
      ),
    )
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export async function findMailboxById(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<MailboxRow | null> {
  const query = ctx.db
    .select()
    .from(inboundMailboxes)
    .where(and(eq(inboundMailboxes.workspaceId, ctx.workspaceId), eq(inboundMailboxes.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

export interface MailboxValues {
  readonly enabled: boolean;
  readonly folders: string[];
  readonly intervalMinutes: number;
  readonly senderFilter?: InboxSenderFilter;
}

export async function insertMailbox(
  ctx: Ctx,
  accountId: string,
  values: MailboxValues,
): Promise<string | null> {
  const [row] = await ctx.db
    .insert(inboundMailboxes)
    .values({ workspaceId: ctx.workspaceId, accountId, ...values })
    .onConflictDoNothing()
    .returning({ id: inboundMailboxes.id });
  return row?.id ?? null;
}

export type MailboxUpdate = Partial<
  Pick<
    typeof inboundMailboxes.$inferInsert,
    | 'enabled'
    | 'folders'
    | 'intervalMinutes'
    | 'senderFilter'
    | 'lastRunFiltered'
    | 'lastRunDeferred'
    | 'fetchRequestedAt'
    | 'lastFetchAt'
    | 'lastSuccessAt'
    | 'lastFailureKind'
    | 'lastFailureDetail'
  >
>;

export async function updateMailbox(ctx: Ctx, id: string, values: MailboxUpdate): Promise<void> {
  await ctx.db
    .update(inboundMailboxes)
    .set(values)
    .where(and(eq(inboundMailboxes.workspaceId, ctx.workspaceId), eq(inboundMailboxes.id, id)));
}

export type FailureValues = {
  readonly lastFailureKind: MailFailureKind | null;
  readonly lastFailureDetail: string | null;
};

// ── folder cursors ─────────────────────────────────────────────────────────────────────────

export async function listCursors(ctx: Ctx, mailboxId: string): Promise<CursorRow[]> {
  return ctx.db
    .select()
    .from(inboundFolderCursors)
    .where(
      and(
        eq(inboundFolderCursors.workspaceId, ctx.workspaceId),
        eq(inboundFolderCursors.mailboxId, mailboxId),
      ),
    );
}

export async function saveCursor(
  ctx: Ctx,
  mailboxId: string,
  values: {
    folder: string;
    serverKey: string;
    uidValidity: number;
    lastUid: number;
    retryFromUid: number | null;
  },
): Promise<void> {
  await ctx.db
    .insert(inboundFolderCursors)
    .values({ workspaceId: ctx.workspaceId, mailboxId, ...values })
    .onConflictDoUpdate({
      target: [
        inboundFolderCursors.workspaceId,
        inboundFolderCursors.mailboxId,
        inboundFolderCursors.folder,
      ],
      set: {
        serverKey: values.serverKey,
        uidValidity: values.uidValidity,
        lastUid: values.lastUid,
        retryFromUid: values.retryFromUid,
        updatedAt: new Date(),
      },
    });
}

// ── messages and attachments ───────────────────────────────────────────────────────────────

export type MessageInsert = Omit<
  typeof inboundMessages.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt'
>;

/**
 * Records a mail – or nothing when it was recorded before (same folder position or same
 * `Message-ID`: the unique indexes decide). Returns the new ID or `null`.
 */
export async function insertMessage(ctx: Ctx, values: MessageInsert): Promise<string | null> {
  const [row] = await ctx.db
    .insert(inboundMessages)
    .values({ workspaceId: ctx.workspaceId, ...values })
    .onConflictDoNothing()
    .returning({ id: inboundMessages.id });
  return row?.id ?? null;
}

/** Whether a mail was recorded before – at the same folder position or by its `Message-ID`. */
export async function messageRecorded(
  ctx: Ctx,
  position: {
    mailboxId: string;
    folder: string;
    uidValidity: number;
    uid: number;
    messageIdHeader: string | null;
  },
): Promise<boolean> {
  const samePosition = and(
    eq(inboundMessages.mailboxId, position.mailboxId),
    eq(inboundMessages.folder, position.folder),
    eq(inboundMessages.uidValidity, position.uidValidity),
    eq(inboundMessages.uid, position.uid),
  );
  const [row] = await ctx.db
    .select({ id: inboundMessages.id })
    .from(inboundMessages)
    .where(
      and(
        eq(inboundMessages.workspaceId, ctx.workspaceId),
        position.messageIdHeader === null
          ? samePosition
          : or(samePosition, eq(inboundMessages.messageIdHeader, position.messageIdHeader)),
      ),
    )
    .limit(1);
  return row !== undefined;
}

/** The newest mails the sender filter held back. */
export async function listFiltered(
  ctx: Ctx,
  mailboxId: string,
  limit: number,
): Promise<MessageRow[]> {
  return ctx.db
    .select()
    .from(inboundMessages)
    .where(
      and(
        eq(inboundMessages.workspaceId, ctx.workspaceId),
        eq(inboundMessages.mailboxId, mailboxId),
        eq(inboundMessages.disposition, 'filtered'),
      ),
    )
    .orderBy(desc(inboundMessages.id))
    .limit(limit);
}

/**
 * IBANs earlier e-invoices of mails from this contact named (normalised, distinct), except on
 * the attachment `exceptId`.
 */
export async function ibansSeenFor(
  ctx: Ctx,
  contactId: string,
  exceptId: string,
): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ iban: inboundAttachments.payeeIban })
    .from(inboundAttachments)
    .innerJoin(
      inboundMessages,
      and(
        eq(inboundMessages.workspaceId, inboundAttachments.workspaceId),
        eq(inboundMessages.id, inboundAttachments.messageId),
      ),
    )
    .where(
      and(
        eq(inboundAttachments.workspaceId, ctx.workspaceId),
        eq(inboundMessages.senderContactId, contactId),
        isNotNull(inboundAttachments.payeeIban),
        ne(inboundAttachments.id, exceptId),
      ),
    );
  return rows.flatMap((row) => (row.iban === null ? [] : [row.iban]));
}

/** Entries with a bank warning nobody confirmed yet (draft or finalized receipt). */
export async function countOpenBankChecks(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ count: count() })
    .from(inboundAttachments)
    .where(
      and(
        eq(inboundAttachments.workspaceId, ctx.workspaceId),
        eq(inboundAttachments.bankWarning, true),
        isNull(inboundAttachments.bankConfirmedAt),
        inArray(inboundAttachments.state, ['draft', 'finalized']),
      ),
    );
  return Number(row?.count ?? 0);
}

export interface AttachmentInsert {
  readonly position: number;
  readonly fileName: string;
  readonly declaredType: string;
  readonly sizeBytes: number;
  readonly state: 'pending' | 'skipped';
  readonly skipReason: InboxSkipReason | null;
  readonly fileId: string | null;
}

export async function insertAttachments(
  ctx: Ctx,
  messageId: string,
  values: readonly AttachmentInsert[],
): Promise<void> {
  if (values.length === 0) return;
  await ctx.db
    .insert(inboundAttachments)
    .values(values.map((value) => ({ workspaceId: ctx.workspaceId, messageId, ...value })));
}

export async function findMessage(ctx: Ctx, id: string): Promise<MessageRow | null> {
  const [row] = await ctx.db
    .select()
    .from(inboundMessages)
    .where(and(eq(inboundMessages.workspaceId, ctx.workspaceId), eq(inboundMessages.id, id)))
    .limit(1);
  return row ?? null;
}

/** The attachments of a mail in the given states, by position, held `FOR UPDATE`. */
export async function lockAttachmentsOf(
  ctx: Ctx,
  messageId: string,
  states: readonly InboxItemState[],
): Promise<AttachmentRow[]> {
  return ctx.db
    .select()
    .from(inboundAttachments)
    .where(
      and(
        eq(inboundAttachments.workspaceId, ctx.workspaceId),
        eq(inboundAttachments.messageId, messageId),
        inArray(inboundAttachments.state, [...states]),
      ),
    )
    .orderBy(inboundAttachments.position)
    .for('update');
}

export async function lockAttachment(ctx: Ctx, id: string): Promise<AttachmentRow | null> {
  const [row] = await ctx.db
    .select()
    .from(inboundAttachments)
    .where(and(eq(inboundAttachments.workspaceId, ctx.workspaceId), eq(inboundAttachments.id, id)))
    .limit(1)
    .for('update');
  return row ?? null;
}

/** Attachments with a receipt (draft or finalized), held `FOR UPDATE`. */
export async function lockAttachmentsOfReceipt(
  ctx: Ctx,
  receiptId: string,
): Promise<AttachmentRow[]> {
  return ctx.db
    .select()
    .from(inboundAttachments)
    .where(
      and(
        eq(inboundAttachments.workspaceId, ctx.workspaceId),
        eq(inboundAttachments.receiptId, receiptId),
      ),
    )
    .for('update');
}

export interface AttachmentUpdate {
  readonly state: InboxItemState;
  readonly receiptId?: string | null;
  readonly eInvoiceSyntax?: EInvoiceSyntax | null;
  readonly eInvoiceEmbedded?: boolean | null;
  readonly findings?: EInvoiceReadFinding[];
  readonly aiReading?: InboxAiReading | null;
  readonly payeeIban?: string | null;
  readonly bankWarning?: boolean;
  readonly bankConfirmedAt?: Date;
  readonly bankConfirmedBy?: string | null;
}

export async function updateAttachment(
  ctx: Ctx,
  id: string,
  values: Partial<AttachmentUpdate>,
): Promise<void> {
  await ctx.db
    .update(inboundAttachments)
    .set(values)
    .where(and(eq(inboundAttachments.workspaceId, ctx.workspaceId), eq(inboundAttachments.id, id)));
}

// ── list ───────────────────────────────────────────────────────────────────────────────────

const VIEW_STATES: Record<Exclude<InboxItemView, 'all'>, readonly InboxItemState[]> = {
  open: ['pending', 'draft', 'failed'],
  skipped: ['skipped'],
  done: ['finalized', 'discarded'],
};

export const statesOfView = (view: InboxItemView): readonly InboxItemState[] | null =>
  view === 'all' ? null : VIEW_STATES[view];

const itemColumns = { attachment: inboundAttachments, message: inboundMessages };

/** Newest first (IDs are time ordered), after the attachment `afterId`, `limit + 1` rows. */
export async function listItems(
  ctx: Ctx,
  view: InboxItemView,
  afterId: string | null,
  limit: number,
): Promise<ItemRow[]> {
  const states = statesOfView(view);
  const conditions: (SQL | undefined)[] = [eq(inboundAttachments.workspaceId, ctx.workspaceId)];
  if (states) conditions.push(inArray(inboundAttachments.state, [...states]));
  if (afterId !== null) conditions.push(lt(inboundAttachments.id, afterId));
  return ctx.db
    .select(itemColumns)
    .from(inboundAttachments)
    .innerJoin(
      inboundMessages,
      and(
        eq(inboundMessages.workspaceId, inboundAttachments.workspaceId),
        eq(inboundMessages.id, inboundAttachments.messageId),
      ),
    )
    .where(and(...conditions))
    .orderBy(desc(inboundAttachments.id))
    .limit(limit + 1);
}

export async function findItem(ctx: Ctx, id: string): Promise<ItemRow | null> {
  const [row] = await ctx.db
    .select(itemColumns)
    .from(inboundAttachments)
    .innerJoin(
      inboundMessages,
      and(
        eq(inboundMessages.workspaceId, inboundAttachments.workspaceId),
        eq(inboundMessages.id, inboundAttachments.messageId),
      ),
    )
    .where(and(eq(inboundAttachments.workspaceId, ctx.workspaceId), eq(inboundAttachments.id, id)))
    .limit(1);
  return row ?? null;
}

/** How many attachments are in each state. */
export async function countByState(ctx: Ctx): Promise<Partial<Record<InboxItemState, number>>> {
  const rows = await ctx.db
    .select({ state: inboundAttachments.state, count: count() })
    .from(inboundAttachments)
    .where(eq(inboundAttachments.workspaceId, ctx.workspaceId))
    .groupBy(inboundAttachments.state);
  return Object.fromEntries(rows.map((row) => [row.state, Number(row.count)]));
}

/** Mails with attachments still `pending` or `failed` – the run tries them again. */
export async function messagesWithOpenWork(
  ctx: Ctx,
  before: Date,
  limit: number,
): Promise<string[]> {
  const rows = await ctx.db
    .selectDistinct({ messageId: inboundAttachments.messageId })
    .from(inboundAttachments)
    .where(
      and(
        eq(inboundAttachments.workspaceId, ctx.workspaceId),
        inArray(inboundAttachments.state, ['pending', 'failed']),
        lt(inboundAttachments.updatedAt, before),
      ),
    )
    .limit(limit);
  return rows.map((row) => row.messageId);
}
