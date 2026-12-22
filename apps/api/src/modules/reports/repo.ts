// The only place with database access of the reports module: the snapshots of closed years
// (R-EUR-07). Every query filters by the workspace of the context; row-level security is the
// second line. Snapshots are only ever inserted – the guards of migration `reports_guards`
// refuse every change and deletion.
import { schema } from '@billjack/db';
import { and, asc, eq } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { euerSnapshots } = schema;

export type SnapshotRow = typeof euerSnapshots.$inferSelect;
export type SnapshotValues = Omit<
  typeof euerSnapshots.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt'
>;

export async function insertSnapshot(ctx: Ctx, values: SnapshotValues): Promise<SnapshotRow> {
  const [row] = await ctx.db
    .insert(euerSnapshots)
    .values({ ...values, workspaceId: ctx.workspaceId })
    .returning();
  if (!row) throw new Error('The snapshot was not stored');
  return row;
}

export async function findSnapshot(ctx: Ctx, taxYear: number): Promise<SnapshotRow | null> {
  const [row] = await ctx.db
    .select()
    .from(euerSnapshots)
    .where(and(eq(euerSnapshots.workspaceId, ctx.workspaceId), eq(euerSnapshots.taxYear, taxYear)))
    .limit(1);
  return row ?? null;
}

export function listSnapshots(ctx: Ctx): Promise<SnapshotRow[]> {
  return ctx.db
    .select()
    .from(euerSnapshots)
    .where(eq(euerSnapshots.workspaceId, ctx.workspaceId))
    .orderBy(asc(euerSnapshots.taxYear));
}
