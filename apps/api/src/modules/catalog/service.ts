// Application logic of the catalog: keeps `search_text`, takes numbers from the range, emits one
// event per change (same transaction). Products are archived, never deleted (PRD-04).
import {
  catalogEvents,
  type CreateProductRequest,
  type Product,
  type ProductListQuery,
  type UpdateProductRequest,
} from '@billjack/contracts';
import { searchWords } from '@billjack/domain';
import { conflict, notFound, numbering, type AppError, type Ctx } from '../../kernel/index.ts';
import { decodeCursor, encodeCursor } from './cursor.ts';
import * as repo from './repo.ts';

type ProductInput = CreateProductRequest | UpdateProductRequest;

const UNIQUE_VIOLATION = '23505';

const hasCode = (value: unknown, code: string): boolean =>
  typeof value === 'object' && value !== null && 'code' in value && value.code === code;

/** The driver error may sit one or two levels down in the ORM's error. */
function isUniqueViolation(error: unknown): boolean {
  return (
    hasCode(error, UNIQUE_VIOLATION) ||
    (error instanceof Error && hasCode(error.cause, UNIQUE_VIOLATION))
  );
}

const numberTaken = (): AppError =>
  conflict('PRODUCT_NUMBER_TAKEN', 'This product number is already used');

/** Lower-case text the list searches in: name, number, description. */
export function buildProductSearchText(parts: {
  name: string;
  number: string | null;
  description: string | null;
}): string {
  return [parts.name, parts.number, parts.description]
    .filter((value): value is string => value !== null && value !== '')
    .join(' ')
    .toLowerCase();
}

function scalarFields(input: ProductInput, number: string | null): repo.ProductInsert {
  return {
    number,
    kind: input.kind,
    name: input.name,
    description: input.description,
    unit: input.unit,
    priceCents: input.priceCents,
    internalNote: input.internalNote,
    searchText: buildProductSearchText({
      name: input.name,
      number,
      description: input.description,
    }),
  };
}

const label = (product: Pick<Product, 'name' | 'number'>): string =>
  `Produkt ${product.name}${product.number ? ` (${product.number})` : ''}`;

export async function createProduct(ctx: Ctx, input: CreateProductRequest): Promise<Product> {
  let number: string | null;
  if (input.number === undefined) {
    // A number that came with an import is stepped over, not handed out twice.
    number = (
      await numbering.next(ctx, 'product', {
        isTaken: (candidate) => repo.numberExists(ctx, candidate, null),
      })
    ).formatted;
  } else {
    number = input.number;
    if (number !== null && (await repo.numberExists(ctx, number, null))) throw numberTaken();
  }
  let product: Product;
  try {
    product = repo.productOf(await repo.insertProduct(ctx, scalarFields(input, number)));
  } catch (error) {
    if (isUniqueViolation(error)) throw numberTaken();
    throw error;
  }
  await ctx.emit(
    catalogEvents.ProductCreated,
    { productId: product.id, kind: product.kind },
    { entity: { type: 'product', id: product.id }, summary: `${label(product)} angelegt` },
  );
  return product;
}

export async function requireProduct(ctx: Ctx, id: string): Promise<Product> {
  const row = await repo.findRow(ctx, id);
  if (!row) throw notFound('Product');
  return repo.productOf(row);
}

/** Fields that differ, for the event and the audit log. Free texts are not copied there. */
function changes(before: Product, after: Product): Record<string, { from: unknown; to: unknown }> {
  const diff: Record<string, { from: unknown; to: unknown }> = {};
  const plain = ['number', 'kind', 'name', 'unit', 'priceCents'] as const;
  for (const field of plain) {
    if (before[field] !== after[field]) diff[field] = { from: before[field], to: after[field] };
  }
  const redacted = 'geändert';
  for (const field of ['description', 'internalNote'] as const) {
    if (before[field] !== after[field]) diff[field] = { from: null, to: redacted };
  }
  return diff;
}

export async function updateProduct(
  ctx: Ctx,
  id: string,
  input: UpdateProductRequest,
): Promise<Product> {
  const before = await requireProduct(ctx, id);
  const number = input.number;
  if (number !== null && number !== before.number && (await repo.numberExists(ctx, number, id))) {
    throw numberTaken();
  }
  let after: Product;
  try {
    after = repo.productOf(await repo.updateProduct(ctx, id, scalarFields(input, number)));
  } catch (error) {
    if (isUniqueViolation(error)) throw numberTaken();
    throw error;
  }
  const diff = changes(before, after);
  const fields = Object.keys(diff);
  if (fields.length > 0) {
    await ctx.emit(
      catalogEvents.ProductUpdated,
      { productId: id, fields },
      { entity: { type: 'product', id }, summary: `${label(after)} geändert`, diff },
    );
  }
  return after;
}

export async function archiveProduct(ctx: Ctx, id: string): Promise<Product> {
  const product = await requireProduct(ctx, id);
  if (product.archivedAt !== null) return product;
  const archived = repo.productOf(await repo.setArchivedAt(ctx, id, ctx.clock.now()));
  await ctx.emit(
    catalogEvents.ProductArchived,
    { productId: id },
    { entity: { type: 'product', id }, summary: `${label(product)} archiviert` },
  );
  return archived;
}

export async function unarchiveProduct(ctx: Ctx, id: string): Promise<Product> {
  const product = await requireProduct(ctx, id);
  if (product.archivedAt === null) return product;
  const restored = repo.productOf(await repo.setArchivedAt(ctx, id, null));
  await ctx.emit(
    catalogEvents.ProductUnarchived,
    { productId: id },
    { entity: { type: 'product', id }, summary: `${label(product)} wiederhergestellt` },
  );
  return restored;
}

export async function listProducts(ctx: Ctx, query: ProductListQuery) {
  const filter: repo.ListFilter = {
    words: searchWords(query.q ?? ''),
    kind: query.kind,
    archived: query.archived,
  };
  const cursor = query.cursor
    ? decodeCursor(query.cursor, query.sort, repo.isPriceSort(query.sort))
    : null;
  const rows = await repo.listQuery(ctx, filter, query.sort, cursor, query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(repo.productOf),
    ...(rows.length > query.limit && last
      ? { nextCursor: encodeCursor(repo.cursorOf(last, query.sort), query.sort) }
      : {}),
  };
}
