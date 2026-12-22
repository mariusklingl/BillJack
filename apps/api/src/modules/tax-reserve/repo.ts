// The only place with database access of the tax-reserve module. Every query filters by the
// workspace of the context; row-level security is the second line. Both tables are append-only
// (migration `tax_reserve_guards`): rows are inserted, never changed or deleted.
import { schema } from '@billjack/db';
import { and, desc, eq, lte, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { taxReserveSettings, taxPrepaymentNotices } = schema;

export type SettingRow = typeof taxReserveSettings.$inferSelect;
export type NoticeRow = typeof taxPrepaymentNotices.$inferSelect;

export const actorId = (ctx: Ctx): string | null =>
  ctx.actor.kind === 'job' ? null : ctx.actor.userId;

/** Newest first: by the day it applies from, then by the moment it was entered. */
const newestSettingFirst = [
  desc(taxReserveSettings.validFrom),
  desc(taxReserveSettings.createdAt),
  desc(taxReserveSettings.id),
];

/** The setting that applies on `day`; `null` before the first save. */
export async function currentSetting(ctx: Ctx, day: string): Promise<SettingRow | null> {
  const [row] = await ctx.db
    .select()
    .from(taxReserveSettings)
    .where(
      and(
        eq(taxReserveSettings.workspaceId, ctx.workspaceId),
        lte(taxReserveSettings.validFrom, day),
      ),
    )
    .orderBy(...newestSettingFirst)
    .limit(1);
  return row ?? null;
}

/** Every setting ever saved, newest first. */
export function settingHistory(ctx: Ctx): Promise<SettingRow[]> {
  return ctx.db
    .select()
    .from(taxReserveSettings)
    .where(eq(taxReserveSettings.workspaceId, ctx.workspaceId))
    .orderBy(...newestSettingFirst);
}

export async function insertSetting(
  ctx: Ctx,
  values: { enabled: boolean; rateBp: number | null; validFrom: string },
): Promise<SettingRow> {
  const [row] = await ctx.db
    .insert(taxReserveSettings)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning();
  if (!row) throw new Error('The setting was not stored');
  return row;
}

/** Notices, newest first within a year, the latest year first. */
export function listNotices(ctx: Ctx, year?: number): Promise<NoticeRow[]> {
  const conditions: SQL[] = [eq(taxPrepaymentNotices.workspaceId, ctx.workspaceId)];
  if (year !== undefined) conditions.push(eq(taxPrepaymentNotices.taxYear, year));
  return ctx.db
    .select()
    .from(taxPrepaymentNotices)
    .where(and(...conditions))
    .orderBy(
      desc(taxPrepaymentNotices.taxYear),
      desc(taxPrepaymentNotices.createdAt),
      desc(taxPrepaymentNotices.id),
    );
}

/** The notice of a year that applies: the newest one entered. */
export async function currentNotice(ctx: Ctx, year: number): Promise<NoticeRow | null> {
  const [row] = await listNotices(ctx, year);
  return row ?? null;
}

export async function insertNotice(
  ctx: Ctx,
  values: {
    taxYear: number;
    q1Cents: number;
    q2Cents: number;
    q3Cents: number;
    q4Cents: number;
    noticeDate: string | null;
  },
): Promise<NoticeRow> {
  const [row] = await ctx.db
    .insert(taxPrepaymentNotices)
    .values({ ...values, workspaceId: ctx.workspaceId, createdBy: actorId(ctx) })
    .returning();
  if (!row) throw new Error('The notice was not stored');
  return row;
}
