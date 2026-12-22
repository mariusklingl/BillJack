// The only place with database access of dunning. Every query filters by the workspace of the
// context; row-level security is the second line. A letter is written once; only its first
// sending is marked – the trigger of `dunning_guards` refuses everything else.
import type { DunningLevel, FileRef } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, inArray, max } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { dunningLevels, dunningNotices, files } = schema;

export type LevelRow = typeof dunningLevels.$inferSelect;
export type NoticeRow = typeof dunningNotices.$inferSelect;
export type NoticeValues = Omit<
  typeof dunningNotices.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'createdBy' | 'sentAt'
>;

export async function loadLevels(ctx: Ctx): Promise<LevelRow[]> {
  return ctx.db
    .select()
    .from(dunningLevels)
    .where(eq(dunningLevels.workspaceId, ctx.workspaceId))
    .orderBy(asc(dunningLevels.level));
}

/** Replaces all levels of the workspace (settings, not records). */
export async function replaceLevels(ctx: Ctx, levels: readonly DunningLevel[]): Promise<void> {
  await ctx.db.delete(dunningLevels).where(eq(dunningLevels.workspaceId, ctx.workspaceId));
  await ctx.db.insert(dunningLevels).values(
    levels.map((level) => ({
      workspaceId: ctx.workspaceId,
      level: level.level,
      name: level.name,
      daysAfterDue: level.daysAfterDue,
      subject: level.subject,
      letterText: level.letterText,
      mailBody: level.mailBody,
      feeCents: level.feeCents,
    })),
  );
}

export async function insertNotice(ctx: Ctx, values: NoticeValues): Promise<string> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(dunningNotices)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      createdBy: actor.kind === 'job' ? null : actor.userId,
    })
    .returning({ id: dunningNotices.id });
  if (!row) throw new Error('Letter was not inserted');
  return row.id;
}

export async function findNotice(
  ctx: Ctx,
  id: string,
  options: { lock?: boolean } = {},
): Promise<NoticeRow | null> {
  const query = ctx.db
    .select()
    .from(dunningNotices)
    .where(and(eq(dunningNotices.workspaceId, ctx.workspaceId), eq(dunningNotices.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

/** The letters of an invoice, newest first. */
export async function noticesOf(ctx: Ctx, invoiceId: string): Promise<NoticeRow[]> {
  return ctx.db
    .select()
    .from(dunningNotices)
    .where(
      and(eq(dunningNotices.workspaceId, ctx.workspaceId), eq(dunningNotices.invoiceId, invoiceId)),
    )
    .orderBy(desc(dunningNotices.createdAt), desc(dunningNotices.id));
}

/** Per invoice: the highest level written so far and the day of the last letter. */
export async function lastLetters(
  ctx: Ctx,
  invoiceIds: readonly string[],
): Promise<Map<string, { level: number; date: string; deadline: string }>> {
  if (invoiceIds.length === 0) return new Map();
  const rows = await ctx.db
    .select({
      invoiceId: dunningNotices.invoiceId,
      level: max(dunningNotices.level),
      date: max(dunningNotices.noticeDate),
      // The latest deadline any letter of the invoice set: the next level waits for it.
      deadline: max(dunningNotices.paymentDeadline),
    })
    .from(dunningNotices)
    .where(
      and(
        eq(dunningNotices.workspaceId, ctx.workspaceId),
        inArray(dunningNotices.invoiceId, [...invoiceIds]),
      ),
    )
    .groupBy(dunningNotices.invoiceId);
  const result = new Map<string, { level: number; date: string; deadline: string }>();
  for (const row of rows) {
    if (row.level !== null && row.date !== null && row.deadline !== null) {
      result.set(row.invoiceId, { level: row.level, date: row.date, deadline: row.deadline });
    }
  }
  return result;
}

export async function markSent(ctx: Ctx, id: string, at: Date): Promise<void> {
  await ctx.db
    .update(dunningNotices)
    .set({ sentAt: at })
    .where(and(eq(dunningNotices.workspaceId, ctx.workspaceId), eq(dunningNotices.id, id)));
}

// CONTRACT-GAP: `FilesService` has no metadata lookup (as in the invoices module): the `FileRef`
// is read from `files` (metadata only, never the storage key).
export async function fileRefOf(ctx: Ctx, fileId: string): Promise<FileRef | null> {
  const [row] = await ctx.db
    .select({
      id: files.id,
      name: files.originalName,
      mime: files.mime,
      sizeBytes: files.sizeBytes,
      sha256: files.sha256,
      createdAt: files.createdAt,
    })
    .from(files)
    .where(and(eq(files.workspaceId, ctx.workspaceId), eq(files.id, fileId)))
    .limit(1);
  return row ? { ...row, createdAt: row.createdAt.toISOString() } : null;
}
