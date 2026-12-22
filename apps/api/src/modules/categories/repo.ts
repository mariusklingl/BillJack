// The only place with database access of the categories module. Every query filters by the
// workspace of the context; row-level security is the second line.
import type { CategoryDirection } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, count, eq, inArray, isNotNull, isNull, max, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { categories, categoryFavorites } = schema;

export type CategoryRow = typeof categories.$inferSelect;
export type CategoryInsert = Omit<
  typeof categories.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt'
>;

export type ArchivedFilter = 'exclude' | 'only' | 'include';

export async function findRow(ctx: Ctx, id: string): Promise<CategoryRow | null> {
  const [row] = await ctx.db
    .select()
    .from(categories)
    .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.id, id)))
    .limit(1);
  return row ?? null;
}

export async function listRows(
  ctx: Ctx,
  filter: { direction?: CategoryDirection | undefined; archived: ArchivedFilter },
): Promise<CategoryRow[]> {
  const conditions: SQL[] = [eq(categories.workspaceId, ctx.workspaceId)];
  if (filter.direction) conditions.push(eq(categories.direction, filter.direction));
  if (filter.archived === 'exclude') conditions.push(isNull(categories.archivedAt));
  if (filter.archived === 'only') conditions.push(isNotNull(categories.archivedAt));
  return await ctx.db
    .select()
    .from(categories)
    .where(and(...conditions))
    .orderBy(asc(categories.sort), asc(categories.id));
}

export async function countSystemRows(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ total: count() })
    .from(categories)
    .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.isSystem, true)));
  return row?.total ?? 0;
}

/** The names of the categories of one's own (no start key), archived ones too. */
export async function ownCategoryNames(ctx: Ctx): Promise<string[]> {
  const rows = await ctx.db
    .select({ name: categories.name })
    .from(categories)
    .where(and(eq(categories.workspaceId, ctx.workspaceId), isNull(categories.key)));
  return rows.map((row) => row.name);
}

/** The category with a start key (`income_tax_prepayment`), archived ones too. */
export async function findRowByKey(ctx: Ctx, key: string): Promise<CategoryRow | null> {
  const [row] = await ctx.db
    .select()
    .from(categories)
    .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.key, key)))
    .limit(1);
  return row ?? null;
}

/**
 * Inserts the start categories that are missing. `(workspace, key)` is unique, so two calls at
 * the same time cannot create a category twice: the second one waits and then skips it.
 */
export async function insertMissingStart(
  ctx: Ctx,
  rows: readonly Omit<CategoryInsert, 'workspaceId' | 'isSystem' | 'createdBy'>[],
): Promise<void> {
  if (rows.length === 0) return;
  await ctx.db
    .insert(categories)
    .values(rows.map((row) => ({ ...row, workspaceId: ctx.workspaceId, isSystem: true })))
    .onConflictDoNothing({ target: [categories.workspaceId, categories.key] });
}

export async function maxSort(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ value: max(categories.sort) })
    .from(categories)
    .where(eq(categories.workspaceId, ctx.workspaceId));
  return row?.value ?? 0;
}

export async function insertOwn(ctx: Ctx, values: CategoryInsert): Promise<string> {
  const [row] = await ctx.db
    .insert(categories)
    .values({ ...values, workspaceId: ctx.workspaceId, isSystem: false })
    .returning({ id: categories.id });
  if (!row) throw new Error('Insert of a category returned no row');
  return row.id;
}

export type CategoryUpdate = Partial<
  Pick<
    CategoryInsert,
    | 'name'
    | 'description'
    | 'groupKey'
    | 'euerPosition'
    | 'allowsDirect'
    | 'isRecurringDefault'
    | 'defaultPrivateSharePct'
  >
>;

export async function updateRow(ctx: Ctx, id: string, values: CategoryUpdate): Promise<void> {
  await ctx.db
    .update(categories)
    .set(values)
    .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.id, id)));
}

export async function setArchivedAt(ctx: Ctx, id: string, at: Date | null): Promise<void> {
  await ctx.db
    .update(categories)
    .set({ archivedAt: at })
    .where(and(eq(categories.workspaceId, ctx.workspaceId), eq(categories.id, id)));
}

// ── favourites (personal marks of a member) ──────────────────────────────────

export async function favoriteIds(
  ctx: Ctx,
  userId: string,
  categoryIds?: readonly string[],
): Promise<Set<string>> {
  const conditions: SQL[] = [
    eq(categoryFavorites.workspaceId, ctx.workspaceId),
    eq(categoryFavorites.userId, userId),
  ];
  if (categoryIds) {
    if (categoryIds.length === 0) return new Set();
    conditions.push(inArray(categoryFavorites.categoryId, [...categoryIds]));
  }
  const rows = await ctx.db
    .select({ categoryId: categoryFavorites.categoryId })
    .from(categoryFavorites)
    .where(and(...conditions));
  return new Set(rows.map((row) => row.categoryId));
}

export async function setFavorite(
  ctx: Ctx,
  userId: string,
  categoryId: string,
  favorite: boolean,
): Promise<void> {
  if (favorite) {
    await ctx.db
      .insert(categoryFavorites)
      .values({ workspaceId: ctx.workspaceId, userId, categoryId })
      .onConflictDoNothing();
    return;
  }
  await ctx.db
    .delete(categoryFavorites)
    .where(
      and(
        eq(categoryFavorites.workspaceId, ctx.workspaceId),
        eq(categoryFavorites.userId, userId),
        eq(categoryFavorites.categoryId, categoryId),
      ),
    );
}
