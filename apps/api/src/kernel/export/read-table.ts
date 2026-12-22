// Reads one table of a module for the export, page by page. The module names
// the table and the columns that never leave the system; this file does the generic part: the
// workspace comes first, the order is stable, values become plain JSON values. Reads only.
import { and, asc, eq, getTableColumns, gt, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import type { Ctx, ExportTable } from '../contract.ts';

/** A value as the export writes it to JSON. */
export type ExportValue =
  | string
  | number
  | boolean
  | null
  | readonly ExportValue[]
  | { readonly [key: string]: ExportValue };

export type ExportRow = { readonly [column: string]: ExportValue };

export interface ExportPage {
  readonly rows: readonly ExportRow[];
  /** Pass it as `after` for the next page; `null` on the last page. */
  readonly next: string | null;
}

/** Plain JSON for whatever a driver returns: instants as ISO text, `undefined` as `null`. */
export function toExportValue(value: unknown): ExportValue {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) return value.map(toExportValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [key, toExportValue(inner)]),
    );
  }
  // A symbol or a function is no data.
  return null;
}

/** All columns of the table by their name in the database (`workspace_id`, `invoice_date`). */
function columnsByName(table: ExportTable): Map<string, AnyPgColumn> {
  return new Map(
    Object.values(getTableColumns(table.table)).map((column) => [column.name, column]),
  );
}

function columnOf(table: ExportTable, byName: Map<string, AnyPgColumn>, name: string): AnyPgColumn {
  const column = byName.get(name);
  if (!column) throw new Error(`Export table "${table.name}": no column "${name}"`);
  return column;
}

/** The columns of the table in the export, as `name in the database → column`. */
function exportedColumns(table: ExportTable): Map<string, AnyPgColumn> {
  const byName = columnsByName(table);
  const omitted = new Set(table.omit ?? []);
  for (const name of omitted) columnOf(table, byName, name);
  return new Map([...byName].filter(([name]) => !omitted.has(name)));
}

/** The names of the columns the export of this table writes, in the order of the table. */
export function exportColumnNames(table: ExportTable): string[] {
  return [...exportedColumns(table).keys()];
}

/**
 * One page of the table's rows of this workspace. Tables sorted by `id` page through with
 * `after` (the ID of the last row); other tables are read whole in one page.
 */
export async function readExportPage(
  ctx: Ctx,
  table: ExportTable,
  after: string | null,
  limit: number,
): Promise<ExportPage> {
  const byName = columnsByName(table);
  const workspace = columnOf(table, byName, 'workspace_id');
  const selection = Object.fromEntries(exportedColumns(table));

  const paged = table.orderBy === undefined;
  const orderColumns = (table.orderBy ?? ['id']).map((name) => columnOf(table, byName, name));
  const id = paged ? columnOf(table, byName, 'id') : null;

  const conditions: SQL[] = [eq(workspace, ctx.workspaceId)];
  if (id && after !== null) conditions.push(gt(id, after));

  const query = ctx.db
    .select(selection)
    .from(table.table)
    .where(and(...conditions))
    .orderBy(...orderColumns.map((column) => asc(column)));
  const raw = await (paged ? query.limit(limit + 1) : query);

  const rows = raw.map((row) =>
    Object.fromEntries(Object.entries(row).map(([key, value]) => [key, toExportValue(value)])),
  );
  if (!paged || rows.length <= limit) return { rows, next: null };
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  const lastId = last?.['id'];
  return { rows: page, next: typeof lastId === 'string' ? lastId : null };
}
