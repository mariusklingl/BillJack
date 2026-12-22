// What other modules may use from categories (receipts, bank allocation, EÜR).
import type { Category, CategoryDirection, EuerPlacement } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import {
  findCategory,
  findStartCategory,
  listCategories as list,
  placementOfCategory,
  requireCategory,
} from './service.ts';

export type { Category };

/** The category, archived ones too; `null` if unknown in this workspace. */
export function getCategory(ctx: Ctx, id: string): Promise<Category | null> {
  return findCategory(ctx, id);
}

/** Active categories, optionally of one direction – for pickers and rules. */
export async function listCategories(
  ctx: Ctx,
  filter: { direction?: CategoryDirection } = {},
): Promise<Category[]> {
  const { items } = await list(ctx, { archived: 'exclude', direction: filter.direction });
  return items;
}

/** Line and code of the category's position in the form of a year; `null` for neutral ones. */
export async function placementFor(
  ctx: Ctx,
  categoryId: string,
  year: number,
): Promise<EuerPlacement | null> {
  return placementOfCategory(await requireCategory(ctx, categoryId), year);
}

/**
 * A start category by its stable key (`income_tax_prepayment`), or the own category of the same
 * name and direction that stands in for it; `null` if neither exists. Reads only – for GET routes.
 */
export function getStartCategory(ctx: Ctx, key: string): Promise<Category | null> {
  return findStartCategory(ctx, key);
}
