// Application logic of the categories: start categories per workspace, own categories with a
// checked EÜR position (R-EUR-02), archiving, personal favourites. Every change emits one event
// in the same transaction; seeding the start categories and favourites emit nothing.
import {
  categoryEvents,
  type categoryListQuerySchema,
  type Category,
  type CategoryDirection,
  type CreateCategoryRequest,
  type EuerPlacement,
  type UpdateCategoryRequest,
} from '@billjack/contracts';
import {
  euerSchemaFor,
  euerSchemaYears,
  listPositions,
  placementOf,
  positionFitsDirection,
} from '@billjack/domain';
import type { z } from 'zod';
import {
  AppError,
  notFound,
  SQLSTATE_IMMUTABLE,
  sqlStateOf,
  type Ctx,
} from '../../kernel/index.ts';
import * as repo from './repo.ts';
import { START_CATEGORIES } from './start-categories.ts';

type CategoryListQuery = z.output<typeof categoryListQuerySchema>;

const ownerUserId = (ctx: Ctx): string | null =>
  ctx.actor.kind === 'job' ? null : ctx.actor.userId;

/** Year of "today" in the workspace; the default tax year for lines shown next to categories. */
const currentYear = (ctx: Ctx): number => Number(ctx.clock.today().slice(0, 4));

/** A name as the start categories compare it: case and surrounding blanks ignored. */
export const sameName = (name: string): string => name.trim().toLowerCase();

/**
 * Makes sure the workspace has every start category. Safe to call any number of times and
 * at the same time: `(workspace, key)` is unique and conflicts are skipped. Archived or renamed
 * start categories stay as they are. A start category that is missing is not added where an own
 * category of the same name exists (a start category added later).
 */
export async function ensureStartCategories(ctx: Ctx): Promise<void> {
  if ((await repo.countSystemRows(ctx)) >= START_CATEGORIES.length) return;
  const ownNames = new Set((await repo.ownCategoryNames(ctx)).map(sameName));
  const rows = START_CATEGORIES.map((start, index) => ({
    key: start.key,
    name: start.name,
    description: start.description,
    groupKey: start.group,
    direction: start.direction,
    euerPosition: start.euerPosition,
    euerPositionMemo: start.euerPositionMemo ?? null,
    allowsDirect: start.allowsDirect,
    isRecurringDefault: start.isRecurringDefault ?? false,
    defaultPrivateSharePct: 0,
    requiredDetails: [...(start.requiredDetails ?? [])],
    sort: (index + 1) * 10,
  }));
  await repo.insertMissingStart(
    ctx,
    rows.filter((row) => !ownNames.has(sameName(row.name))),
  );
}

function toCategory(row: repo.CategoryRow, year: number, favorites: ReadonlySet<string>): Category {
  return {
    id: row.id,
    key: row.key,
    name: row.name,
    description: row.description,
    group: row.groupKey,
    direction: row.direction,
    euerPosition: row.euerPosition,
    euerPositionMemo: row.euerPositionMemo,
    placement: row.euerPosition ? placementOf(row.euerPosition, year) : null,
    allowsDirect: row.allowsDirect,
    isRecurringDefault: row.isRecurringDefault,
    defaultPrivateSharePct: row.defaultPrivateSharePct,
    requiredDetails: row.requiredDetails.filter(isDetailKey),
    isSystem: row.isSystem,
    isFavorite: favorites.has(row.id),
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

const DETAIL_KEYS: ReadonlySet<string> = new Set([
  'occasion',
  'participants',
  'place',
  'recipient',
  'kilometers',
  'route',
  'days',
]);
function isDetailKey(value: string): value is Category['requiredDetails'][number] {
  return DETAIL_KEYS.has(value);
}

async function favoritesOf(ctx: Ctx, ids: readonly string[]): Promise<Set<string>> {
  const userId = ownerUserId(ctx);
  return userId ? await repo.favoriteIds(ctx, userId, ids) : new Set();
}

export async function listCategories(
  ctx: Ctx,
  query: CategoryListQuery,
): Promise<{ taxYear: number; items: Category[] }> {
  await ensureStartCategories(ctx);
  const year = query.year ?? currentYear(ctx);
  const rows = await repo.listRows(ctx, { direction: query.direction, archived: query.archived });
  const favorites = await favoritesOf(
    ctx,
    rows.map((row) => row.id),
  );
  return {
    taxYear: euerSchemaFor(year).schema.taxYear,
    items: rows.map((row) => toCategory(row, year, favorites)),
  };
}

/** The category (archived ones too) as the interface shows it; `null` if unknown here. */
export async function findCategory(
  ctx: Ctx,
  id: string,
  year: number = currentYear(ctx),
): Promise<Category | null> {
  await ensureStartCategories(ctx);
  const row = await repo.findRow(ctx, id);
  if (!row) return null;
  return toCategory(row, year, await favoritesOf(ctx, [row.id]));
}

/**
 * A start category by its key, reading only (never seeds, safe in a GET): the row with the key,
 * or else a category of one's own with the same name and direction that took its place (see
 * `ensureStartCategories`). Archived ones count too – bookings on them stay. `null` if neither.
 */
export async function findStartCategory(ctx: Ctx, key: string): Promise<Category | null> {
  const start = START_CATEGORIES.find((candidate) => candidate.key === key);
  if (!start) return null;
  const row =
    (await repo.findRowByKey(ctx, key)) ??
    (await repo.listRows(ctx, { direction: start.direction, archived: 'include' })).find(
      (candidate) => candidate.key === null && sameName(candidate.name) === sameName(start.name),
    ) ??
    null;
  if (!row) return null;
  return toCategory(row, currentYear(ctx), await favoritesOf(ctx, [row.id]));
}

export async function requireCategory(ctx: Ctx, id: string): Promise<Category> {
  const category = await findCategory(ctx, id);
  if (!category) throw notFound('Category');
  return category;
}

/** The positions a category of one's own may point to: lines that are summed from bookings. */
export function selectablePositions(year: number) {
  const { schema } = euerSchemaFor(year);
  return {
    taxYear: schema.taxYear,
    verified: schema.verified,
    items: listPositions(year).filter((position) => position.kind === 'value'),
  };
}

/** A position is selectable only if every shipped year has it as a booked line (R-EUR-02). */
function isSelectable(positionKey: string): boolean {
  return euerSchemaYears().every((year) =>
    listPositions(year).some(
      (position) => position.key === positionKey && position.kind === 'value',
    ),
  );
}

const positionUnknown = (message: string): AppError =>
  new AppError(422, 'CATEGORY_EUER_POSITION_UNKNOWN', message);

function assertPositionFits(direction: CategoryDirection, position: string | null): void {
  if (direction === 'neutral') {
    if (position !== null) throw positionUnknown('A neutral category has no EÜR position');
    return;
  }
  if (position === null || !isSelectable(position) || !positionFitsDirection(position, direction)) {
    throw positionUnknown('The EÜR position is unknown or does not fit the direction');
  }
}

export async function createCategory(ctx: Ctx, input: CreateCategoryRequest): Promise<Category> {
  await ensureStartCategories(ctx);
  assertPositionFits(input.direction, input.euerPosition);
  const id = await repo.insertOwn(ctx, {
    key: null,
    name: input.name,
    description: input.description,
    groupKey: input.group,
    direction: input.direction,
    euerPosition: input.euerPosition,
    euerPositionMemo: null,
    allowsDirect: input.allowsDirect,
    isRecurringDefault: input.isRecurringDefault,
    defaultPrivateSharePct: input.defaultPrivateSharePct,
    requiredDetails: [],
    sort: (await repo.maxSort(ctx)) + 10,
    createdBy: ownerUserId(ctx),
  });
  await ctx.emit(
    categoryEvents.CategoryCreated,
    { categoryId: id },
    { entity: { type: 'category', id }, summary: `Kategorie „${input.name}“ angelegt` },
  );
  return await requireCategory(ctx, id);
}

export async function updateCategory(
  ctx: Ctx,
  id: string,
  input: UpdateCategoryRequest,
): Promise<Category> {
  const before = await requireCategory(ctx, id);
  if (before.isSystem) {
    if (input.euerPosition !== before.euerPosition) {
      throw new AppError(
        422,
        'CATEGORY_SYSTEM_READONLY',
        'The EÜR position of a start category cannot be changed',
      );
    }
  } else if (input.euerPosition !== before.euerPosition) {
    assertPositionFits(before.direction, input.euerPosition);
  }
  try {
    await repo.updateRow(ctx, id, {
      name: input.name,
      description: input.description,
      groupKey: input.group,
      euerPosition: input.euerPosition,
      allowsDirect: input.allowsDirect,
      isRecurringDefault: input.isRecurringDefault,
      defaultPrivateSharePct: input.defaultPrivateSharePct,
    });
  } catch (error) {
    // The database knows whether a booking uses the category (guard `categories_guard`): a direct
    // booking, an item of a finalized receipt or a fixed asset fixes its position (R-EUR-02) –
    // otherwise past bookings, even of a closed year, would move to another line of the EÜR.
    if (input.euerPosition !== before.euerPosition && sqlStateOf(error) === SQLSTATE_IMMUTABLE) {
      throw new AppError(
        409,
        'CATEGORY_IN_USE',
        'The EÜR position of a category that bookings use cannot be changed',
      );
    }
    throw error;
  }
  const after = await requireCategory(ctx, id);
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  const compared = [
    'name',
    'description',
    'group',
    'euerPosition',
    'allowsDirect',
    'isRecurringDefault',
    'defaultPrivateSharePct',
  ] as const;
  for (const field of compared) {
    if (before[field] !== after[field]) diff[field] = { from: before[field], to: after[field] };
  }
  const fields = Object.keys(diff);
  if (fields.length > 0) {
    await ctx.emit(
      categoryEvents.CategoryUpdated,
      { categoryId: id, fields },
      { entity: { type: 'category', id }, summary: `Kategorie „${after.name}“ geändert`, diff },
    );
  }
  return after;
}

export async function archiveCategory(ctx: Ctx, id: string): Promise<Category> {
  const category = await requireCategory(ctx, id);
  if (category.archivedAt !== null) return category;
  await repo.setArchivedAt(ctx, id, ctx.clock.now());
  await ctx.emit(
    categoryEvents.CategoryArchived,
    { categoryId: id },
    { entity: { type: 'category', id }, summary: `Kategorie „${category.name}“ archiviert` },
  );
  return await requireCategory(ctx, id);
}

export async function unarchiveCategory(ctx: Ctx, id: string): Promise<Category> {
  const category = await requireCategory(ctx, id);
  if (category.archivedAt === null) return category;
  await repo.setArchivedAt(ctx, id, null);
  await ctx.emit(
    categoryEvents.CategoryUnarchived,
    { categoryId: id },
    { entity: { type: 'category', id }, summary: `Kategorie „${category.name}“ wiederhergestellt` },
  );
  return await requireCategory(ctx, id);
}

/** A personal mark of the signed-in member; no event, it is not a change of the books. */
export async function setFavorite(ctx: Ctx, id: string, favorite: boolean): Promise<Category> {
  const category = await requireCategory(ctx, id);
  const userId = ownerUserId(ctx);
  if (userId) await repo.setFavorite(ctx, userId, category.id, favorite);
  return await requireCategory(ctx, id);
}

export function placementOfCategory(
  category: Pick<Category, 'euerPosition'>,
  year: number,
): EuerPlacement | null {
  return category.euerPosition ? placementOf(category.euerPosition, year) : null;
}
