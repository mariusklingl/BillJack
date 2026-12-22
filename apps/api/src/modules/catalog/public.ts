// What other modules may use from the catalog (invoices, recurring invoices, migration).
import type { Product } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { searchWords } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';
import { createProduct } from './service.ts';

/** Creates a product exactly as `POST /products` does (number range, events, search index). */
export { createProduct };

/** The product, archived ones too; `null` if unknown in this workspace. */
export async function getProduct(ctx: Ctx, id: string): Promise<Product | null> {
  const row = await repo.findRow(ctx, id);
  return row ? repo.productOf(row) : null;
}

export interface ProductSearch {
  readonly q: string;
  readonly limit: number;
}

/** For pickers: active products matching every word of `q`; archived ones never. */
export async function searchProducts(ctx: Ctx, search: ProductSearch): Promise<Product[]> {
  const rows = await repo.searchRows(
    ctx,
    searchWords(search.q),
    Math.min(Math.max(search.limit, 1), 100),
  );
  return rows.map(repo.productOf);
}

/** Ids of the workspace's products (archived ones too) after `after`, at most `limit` – for the search index. */
export function listProductIds(ctx: Ctx, after: string | null, limit: number): Promise<string[]> {
  return repo.idPage(ctx, after, Math.min(Math.max(limit, 1), 500));
}

export interface ProductKey {
  readonly number: string | null;
  readonly name: string;
}

/** What the data takeover compares against: number and name of every product (archived too). */
export function listProductKeys(ctx: Ctx): Promise<ProductKey[]> {
  return ctx.db
    .select({ number: schema.products.number, name: schema.products.name })
    .from(schema.products)
    .where(eq(schema.products.workspaceId, ctx.workspaceId))
    .orderBy(asc(schema.products.id));
}

/** Whether any product has a number – the start value of the range is fixed from then on (R-NUM-05). */
export async function hasNumberedProducts(ctx: Ctx): Promise<boolean> {
  const [row] = await ctx.db
    .select({ id: schema.products.id })
    .from(schema.products)
    .where(and(eq(schema.products.workspaceId, ctx.workspaceId), isNotNull(schema.products.number)))
    .limit(1);
  return row !== undefined;
}
