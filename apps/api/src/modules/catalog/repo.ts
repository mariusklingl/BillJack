// The only place with database access of the catalog module. Every query filters by the
// workspace of the context; row-level security is the second line.
import type { Product, ProductListQuery } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, desc, eq, gt, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';

const { products } = schema;

export type ProductRow = typeof products.$inferSelect;
export type ProductInsert = Omit<
  typeof products.$inferInsert,
  'id' | 'workspaceId' | 'createdAt' | 'updatedAt' | 'createdBy' | 'archivedAt'
>;

const inWorkspace = (ctx: Ctx, id: string) =>
  and(eq(products.workspaceId, ctx.workspaceId), eq(products.id, id));

export function productOf(row: ProductRow): Product {
  return {
    id: row.id,
    number: row.number,
    kind: row.kind,
    name: row.name,
    description: row.description,
    unit: row.unit,
    priceCents: row.priceCents,
    internalNote: row.internalNote,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function findRow(ctx: Ctx, id: string): Promise<ProductRow | null> {
  const [row] = await ctx.db.select().from(products).where(inWorkspace(ctx, id)).limit(1);
  return row ?? null;
}

export async function numberExists(
  ctx: Ctx,
  number: string,
  exceptId: string | null,
): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.workspaceId, ctx.workspaceId),
        eq(products.number, number),
        exceptId ? ne(products.id, exceptId) : undefined,
      ),
    )
    .limit(1);
  return row !== undefined;
}

export async function insertProduct(ctx: Ctx, values: ProductInsert): Promise<ProductRow> {
  const actor = ctx.actor;
  const [row] = await ctx.db
    .insert(products)
    .values({
      ...values,
      workspaceId: ctx.workspaceId,
      createdBy: actor.kind === 'user' ? actor.userId : null,
    })
    .returning();
  if (!row) throw new Error('Product was not inserted');
  return row;
}

export async function updateProduct(
  ctx: Ctx,
  id: string,
  values: ProductInsert,
): Promise<ProductRow> {
  const [row] = await ctx.db
    .update(products)
    .set({ ...values, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id))
    .returning();
  if (!row) throw new Error('Product was not updated');
  return row;
}

export async function setArchivedAt(ctx: Ctx, id: string, at: Date | null): Promise<ProductRow> {
  const [row] = await ctx.db
    .update(products)
    .set({ archivedAt: at, updatedAt: ctx.clock.now() })
    .where(inWorkspace(ctx, id))
    .returning();
  if (!row) throw new Error('Product was not updated');
  return row;
}

// ── lists ────────────────────────────────────────────────────────────────────

/** `like` patterns: the user's words are searched for literally. */
const escapeLike = (word: string): string => word.replace(/[\\%_]/g, (char) => `\\${char}`);

function searchCondition(words: readonly string[]): SQL | undefined {
  if (words.length === 0) return undefined;
  return and(
    ...words.map((word) => sql`${products.searchText} like ${`%${escapeLike(word)}%`} escape '\\'`),
  );
}

export interface ListFilter {
  readonly words: readonly string[];
  readonly kind?: Product['kind'] | undefined;
  readonly archived: ProductListQuery['archived'];
}

function listCondition(ctx: Ctx, filter: ListFilter): SQL | undefined {
  return and(
    eq(products.workspaceId, ctx.workspaceId),
    searchCondition(filter.words),
    filter.kind ? eq(products.kind, filter.kind) : undefined,
    filter.archived === 'exclude' ? isNull(products.archivedAt) : undefined,
    filter.archived === 'only' ? isNotNull(products.archivedAt) : undefined,
  );
}

export interface PageCursor {
  readonly value: string;
  readonly id: string;
}

type SortKey = 'name' | 'number' | 'price';

/** Sorting by name uses the index (workspace, name, id); the others sort without one. */
const SORTS: Record<ProductListQuery['sort'], { key: SortKey; descending: boolean }> = {
  name: { key: 'name', descending: false },
  '-name': { key: 'name', descending: true },
  number: { key: 'number', descending: false },
  '-number': { key: 'number', descending: true },
  price: { key: 'price', descending: false },
  '-price': { key: 'price', descending: true },
};

export const isPriceSort = (sort: ProductListQuery['sort']): boolean => SORTS[sort].key === 'price';

const sortColumn = (key: SortKey): SQL =>
  key === 'name'
    ? sql`${products.name}`
    : key === 'number'
      ? sql`coalesce(${products.number}, '')`
      : sql`${products.priceCents}`;

export function cursorOf(row: ProductRow, sort: ProductListQuery['sort']): PageCursor {
  const { key } = SORTS[sort];
  return {
    value:
      key === 'name' ? row.name : key === 'number' ? (row.number ?? '') : String(row.priceCents),
    id: row.id,
  };
}

/** The page query (not run yet), so a test can ask the database for its plan. */
export function listQuery(
  ctx: Ctx,
  filter: ListFilter,
  sort: ProductListQuery['sort'],
  cursor: PageCursor | null,
  limit: number,
) {
  const { key, descending } = SORTS[sort];
  const column = sortColumn(key);
  const value = key === 'price' && cursor ? sql`${cursor.value}::bigint` : sql`${cursor?.value}`;
  const after = cursor
    ? descending
      ? sql`(${column}, ${products.id}) < (${value}, ${cursor.id}::uuid)`
      : sql`(${column}, ${products.id}) > (${value}, ${cursor.id}::uuid)`
    : undefined;
  const order = descending ? desc : asc;
  return ctx.db
    .select()
    .from(products)
    .where(and(listCondition(ctx, filter), after))
    .orderBy(order(column), order(products.id))
    .limit(limit);
}

/** Active products for pickers: by words, archived ones never. */
export async function searchRows(
  ctx: Ctx,
  words: readonly string[],
  limit: number,
): Promise<ProductRow[]> {
  return ctx.db
    .select()
    .from(products)
    .where(listCondition(ctx, { words, archived: 'exclude' }))
    .orderBy(asc(products.name), asc(products.id))
    .limit(limit);
}

/** Ids of the workspace's products in id order, after `after` (the index rebuild of the search). */
export async function idPage(ctx: Ctx, after: string | null, limit: number): Promise<string[]> {
  const rows = await ctx.db
    .select({ id: products.id })
    .from(products)
    .where(
      and(
        eq(products.workspaceId, ctx.workspaceId),
        after === null ? undefined : gt(products.id, after),
      ),
    )
    .orderBy(asc(products.id))
    .limit(limit);
  return rows.map((row) => row.id);
}
