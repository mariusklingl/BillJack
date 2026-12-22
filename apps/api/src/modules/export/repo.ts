// The only place of the export module with queries: `export_jobs`. Every query names the
// workspace first.
import type { ExportKind } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const table = schema.exportJobs;
export type JobRow = typeof table.$inferSelect;

export async function insertJob(
  ctx: Ctx,
  values: { kind: ExportKind; year: number | null; requestedBy: string | null },
): Promise<JobRow> {
  const [row] = await ctx.db
    .insert(table)
    .values({ id: uuidv7(ctx.clock.now().getTime()), workspaceId: ctx.workspaceId, ...values })
    .returning();
  if (!row) throw new Error('Export job was not created');
  return row;
}

export async function findJob(ctx: Ctx, id: string, lock = false): Promise<JobRow | null> {
  const query = ctx.db
    .select()
    .from(table)
    .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.id, id)))
    .limit(1);
  const [row] = await (lock ? query.for('update') : query);
  return row ?? null;
}

export async function listJobs(
  ctx: Ctx,
  kinds: readonly ExportKind[],
  limit: number,
): Promise<JobRow[]> {
  return ctx.db
    .select()
    .from(table)
    .where(and(eq(table.workspaceId, ctx.workspaceId), inArray(table.kind, [...kinds])))
    .orderBy(desc(table.createdAt), desc(table.id))
    .limit(limit);
}

/** A job of this kind (and year) that is still queued or running. */
export async function findActive(
  ctx: Ctx,
  kind: ExportKind,
  year: number | null,
): Promise<JobRow | null> {
  const rows = await ctx.db
    .select()
    .from(table)
    .where(
      and(eq(table.workspaceId, ctx.workspaceId), inArray(table.status, ['queued', 'running'])),
    )
    .limit(50);
  return rows.find((row) => row.kind === kind && row.year === year) ?? null;
}

export async function updateJob(
  ctx: Ctx,
  id: string,
  values: Partial<typeof table.$inferInsert>,
): Promise<void> {
  await ctx.db
    .update(table)
    .set(values)
    .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.id, id)));
}

export async function findByTicket(ctx: Ctx, ticketHash: string): Promise<JobRow | null> {
  const [row] = await ctx.db
    .select()
    .from(table)
    .where(and(eq(table.workspaceId, ctx.workspaceId), eq(table.ticketHash, ticketHash)))
    .limit(1);
  return row ?? null;
}

/**
 * Takes the one download: only the request that sets `downloaded_at` on a job that still has it
 * unset gets `true`; the address is cleared with it.
 */
export async function consumeTicket(
  ctx: Ctx,
  id: string,
  ticketHash: string,
  at: Date,
): Promise<boolean> {
  const rows = await ctx.db
    .update(table)
    .set({
      downloadedAt: at,
      ticketHash: null,
      ticketSessionId: null,
      ticketExpiresAt: null,
    })
    .where(
      and(
        eq(table.workspaceId, ctx.workspaceId),
        eq(table.id, id),
        eq(table.ticketHash, ticketHash),
        isNull(table.downloadedAt),
      ),
    )
    .returning({ id: table.id });
  return rows.length === 1;
}
