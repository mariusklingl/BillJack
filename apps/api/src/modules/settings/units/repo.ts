// Database access of the units list (SET-07). Every query filters by workspace.
import { schema } from '@billjack/db';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Ctx } from '../../../kernel/index.ts';

export type UnitRow = typeof schema.units.$inferSelect;

export async function listUnitRows(ctx: Ctx): Promise<UnitRow[]> {
  const table = schema.units;
  return ctx.db
    .select()
    .from(table)
    .where(eq(table.workspaceId, ctx.workspaceId))
    .orderBy(asc(table.sort), asc(table.id));
}

export async function insertUnit(ctx: Ctx, label: string, sort: number): Promise<string> {
  const [row] = await ctx.db
    .insert(schema.units)
    .values({ workspaceId: ctx.workspaceId, label, sort })
    .returning({ id: schema.units.id });
  if (!row) throw new Error('unit not inserted');
  return row.id;
}

/** Defaults of a new workspace; a unit that exists already is left alone. */
export async function insertDefaultUnits(ctx: Ctx, labels: readonly string[]): Promise<void> {
  if (labels.length === 0) return;
  await ctx.db
    .insert(schema.units)
    .values(labels.map((label, sort) => ({ workspaceId: ctx.workspaceId, label, sort })))
    .onConflictDoNothing();
}

export async function updateUnit(
  ctx: Ctx,
  id: string,
  values: { label?: string; sort?: number },
): Promise<void> {
  const table = schema.units;
  await ctx.db
    .update(table)
    .set(values)
    .where(and(eq(table.id, id), eq(table.workspaceId, ctx.workspaceId)));
}

/** Gives the units a label no list can contain, so labels can swap places (unique index). */
export async function parkLabels(ctx: Ctx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const table = schema.units;
  await ctx.db
    .update(table)
    .set({ label: sql`'~' || ${table.id}::text` })
    .where(and(inArray(table.id, [...ids]), eq(table.workspaceId, ctx.workspaceId)));
}

export async function deleteUnits(ctx: Ctx, ids: readonly string[]): Promise<void> {
  if (ids.length === 0) return;
  const table = schema.units;
  await ctx.db
    .delete(table)
    .where(and(inArray(table.id, [...ids]), eq(table.workspaceId, ctx.workspaceId)));
}
