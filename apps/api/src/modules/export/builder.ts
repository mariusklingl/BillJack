// Builds the archive of an export (SET-12): every table of every source as CSV
// and JSON, every stored file exactly once under its own ID, a manifest with a SHA-256 for each
// entry. The export for the tax adviser is the same builder over one year: the rows the tables
// assign to the year, then every row these rows point at by a foreign key – the invoice of 2025
// paid in 2026, the bank line of January whose payment the ten-day rule put into December, the
// categories, contacts and payment accounts (R-GOBD-02, R-GOBD-06) – the files all of them name,
// and the documents the modules render for the year (EÜR, register of assets). No row of the
// archive points at a row the archive lacks. Reads only.
import { createHash } from 'node:crypto';
import type { ExportKind, ExportManifest } from '@billjack/contracts';
import { getTableConfig, type AnyPgTable } from 'drizzle-orm/pg-core';
import {
  csvDocument,
  exportColumnNames,
  files,
  readExportPage,
  type Ctx,
  type CsvValue,
  type ExportRow,
  type ExportSource,
  type ExportTable,
  type ExportValue,
} from '../../kernel/index.ts';
import { FILES_TABLE } from './kernel-source.ts';
import { createZip, type ZipEntry } from './zip.ts';

const PAGE_SIZE = 500;
/** The archive is built from a database transaction: it stays well below the 4 GiB of plain ZIP. */
export const MAX_ARCHIVE_BYTES = 1_500_000_000;

export interface BuiltArchive {
  readonly bytes: Uint8Array;
  readonly manifest: ExportManifest;
  readonly tableCount: number;
  readonly rowCount: number;
  readonly fileCount: number;
}

export interface BuildOptions {
  readonly kind: ExportKind;
  readonly year: number | null;
}

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** A name safe to unpack anywhere: letters, digits, umlauts, `.`, `_`, `-`, space. */
export function safeName(name: string): string {
  const cleaned = name
    .normalize('NFC')
    .replace(/[^A-Za-z0-9ÄÖÜäöüß._ -]+/gu, '_')
    .replace(/^[. ]+/u, '')
    .trim();
  return [...(cleaned === '' ? 'datei' : cleaned)].slice(0, 80).join('');
}

/** One cell of the CSV: text of the user (defused) or a number the database holds. */
function csvValueOf(value: ExportValue): CsvValue {
  if (value === null) return '';
  if (typeof value === 'number') return { number: String(value) };
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

class Archive {
  readonly entries: ZipEntry[] = [];
  private size = 0;

  add(name: string, bytes: Uint8Array): { path: string; bytes: number; sha256: string } {
    this.size += bytes.length;
    if (this.size > MAX_ARCHIVE_BYTES) throw new ArchiveTooLargeError();
    this.entries.push({ name, bytes });
    return { path: name, bytes: bytes.length, sha256: sha256(bytes) };
  }
}

export class ArchiveTooLargeError extends Error {
  constructor() {
    super('The archive is too large');
    this.name = 'ArchiveTooLargeError';
  }
}

const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

/** True when the value of a date column (`2027-03-04`) or a year (`2027`) lies in the year. */
function inYear(value: ExportValue | undefined, year: number): boolean {
  if (typeof value === 'number') return value === year;
  return typeof value === 'string' && value.startsWith(`${String(year)}-`);
}

interface Selected {
  readonly rows: ExportRow[];
}

/** Reads a table whole, page by page, keeping the rows the filter lets through. */
async function readTable(
  ctx: Ctx,
  table: ExportTable,
  keep: (row: ExportRow) => boolean,
): Promise<Selected> {
  const rows: ExportRow[] = [];
  let after: string | null = null;
  do {
    const page = await readExportPage(ctx, table, after, PAGE_SIZE);
    for (const row of page.rows) if (keep(row)) rows.push(row);
    after = page.next;
  } while (after !== null);
  return { rows };
}

/**
 * Master data the export of a year holds whole: the categories say which EÜR line each category
 * feeds (R-GOBD-06, also those no row of the year names), the tax status periods say which
 * regime applied. Neither holds a secret.
 */
const WHOLE_IN_TAX_YEAR: ReadonlySet<string> = new Set(['categories', 'tax_status_periods']);

/** A foreign key of an export table: the column (database name) and the table it points at. */
interface Reference {
  readonly column: string;
  readonly target: AnyPgTable;
}

/**
 * The single-column references of a table to the `id` of another table, as the schema declares
 * them. Composite keys that pair `workspace_id` with an ID count with the ID column.
 */
function referencesOf(table: AnyPgTable): Reference[] {
  const out: Reference[] = [];
  for (const key of getTableConfig(table).foreignKeys) {
    const { columns, foreignColumns, foreignTable } = key.reference();
    columns.forEach((column, index) => {
      if (column.name === 'workspace_id') return;
      if (foreignColumns[index]?.name !== 'id') return;
      out.push({ column: column.name, target: foreignTable });
    });
  }
  return out;
}

const idOf = (row: ExportRow): string | null => {
  const id = row['id'];
  return typeof id === 'string' ? id : null;
};

/**
 * The rows of the tax year, table by table (R-GOBD-02, R-GOBD-06, SET-12):
 * 1. the rows whose date column lies in the year, and the master data held whole;
 * 2. the rows of a child table whose parent is kept;
 * 3. every row a kept row points at by a foreign key (documents paid in the year, bank lines,
 *    categories, contacts, payment accounts …) – then 2. and 3. again until nothing is added.
 * Returns the kept rows by table name and the IDs of the stored files they point at.
 */
async function selectTaxYear(
  ctx: Ctx,
  tables: readonly ExportTable[],
  filesTable: ExportTable | null,
  year: number,
): Promise<{ kept: Map<string, Map<string, ExportRow>>; fileIds: Set<string> }> {
  const byTable = new Map<AnyPgTable, ExportTable>(tables.map((table) => [table.table, table]));
  const whole = new Map<string, Map<string, ExportRow>>();
  const allRows = async (table: ExportTable): Promise<Map<string, ExportRow>> => {
    const found = whole.get(table.name);
    if (found) return found;
    const { rows } = await readTable(ctx, table, () => true);
    const indexed = new Map<string, ExportRow>();
    rows.forEach((row, index) => indexed.set(idOf(row) ?? `#${String(index)}`, row));
    whole.set(table.name, indexed);
    return indexed;
  };

  const kept = new Map<string, Map<string, ExportRow>>();
  const keptOf = (table: ExportTable): Map<string, ExportRow> => {
    const found = kept.get(table.name);
    if (found) return found;
    const created = new Map<string, ExportRow>();
    kept.set(table.name, created);
    return created;
  };
  for (const table of tables) {
    if (WHOLE_IN_TAX_YEAR.has(table.name)) {
      const target = keptOf(table);
      for (const [id, row] of await allRows(table)) target.set(id, row);
      continue;
    }
    const rule = table.year;
    if (!rule || 'parent' in rule) continue;
    const target = keptOf(table);
    for (const [id, row] of await allRows(table)) {
      if (inYear(row[rule.column], year)) target.set(id, row);
    }
  }

  const fileIds = new Set<string>();
  const references = new Map(tables.map((table) => [table.name, referencesOf(table.table)]));
  let added = true;
  while (added) {
    added = false;
    for (const table of tables) {
      const rule = table.year;
      if (!rule || !('parent' in rule)) continue;
      const parents = kept.get(rule.parent);
      if (!parents || parents.size === 0) continue;
      const target = keptOf(table);
      for (const [id, row] of await allRows(table)) {
        const parent = row[rule.column];
        if (typeof parent === 'string' && parents.has(parent) && !target.has(id)) {
          target.set(id, row);
          added = true;
        }
      }
    }
    for (const table of tables) {
      const rows = kept.get(table.name);
      if (!rows || rows.size === 0) continue;
      for (const row of [...rows.values()]) {
        for (const column of table.files ?? []) {
          const id = row[column];
          if (typeof id === 'string') fileIds.add(id);
        }
        for (const reference of references.get(table.name) ?? []) {
          const value = row[reference.column];
          if (typeof value !== 'string') continue;
          if (filesTable && reference.target === filesTable.table) {
            fileIds.add(value);
            continue;
          }
          const targetTable = byTable.get(reference.target);
          if (!targetTable) continue; // not exported at all (users, workspaces)
          const target = keptOf(targetTable);
          if (target.has(value)) continue;
          const found = (await allRows(targetTable)).get(value);
          if (!found) continue;
          target.set(value, found);
          added = true;
        }
      }
    }
  }
  return { kept, fileIds };
}

export async function buildArchive(
  ctx: Ctx,
  sources: readonly ExportSource[],
  options: BuildOptions,
): Promise<BuiltArchive> {
  const { kind, year } = options;
  const taxYear = kind === 'tax_year' ? year : null;
  if (kind === 'tax_year' && year === null) throw new Error('A tax-year export needs its year');

  const archive = new Archive();
  const manifestTables: ExportManifest['tables'] = [];
  let fileIds = new Set<string>();
  let rowCount = 0;
  const filesTable =
    sources.flatMap((source) => source.tables).find((table) => table.name === FILES_TABLE) ?? null;

  let selection: Map<string, Map<string, ExportRow>> | null = null;
  if (taxYear !== null) {
    const tables = sources
      .flatMap((source) => source.tables)
      .filter((table) => table.name !== FILES_TABLE);
    const selected = await selectTaxYear(ctx, tables, filesTable, taxYear);
    selection = selected.kept;
    fileIds = selected.fileIds;
  }

  for (const source of sources) {
    for (const table of source.tables) {
      if (table.name === FILES_TABLE) continue; // written last: it knows which files are named
      let rows: ExportRow[];
      if (selection === null) {
        rows = (await readTable(ctx, table, () => true)).rows;
        for (const column of table.files ?? []) {
          for (const row of rows) {
            const id = row[column];
            if (typeof id === 'string') fileIds.add(id);
          }
        }
      } else {
        rows = [...(selection.get(table.name)?.values() ?? [])];
        // A table with a rule of its own is always written (empty, too); others when a row of
        // the year points at them.
        if (!table.year && rows.length === 0) continue;
      }
      manifestTables.push(writeTable(archive, source.key, table, rows));
      rowCount += rows.length;
    }
  }

  // The files table and the files themselves: all of them in the full export, those the year's
  // rows name in the other.
  const kept: ExportManifest['files'] = [];
  if (filesTable) {
    const wanted = taxYear === null ? null : fileIds;
    const { rows } = await readTable(ctx, filesTable, (row) => {
      const id = row['id'];
      // The archives of earlier exports are no business data: they would grow with every export.
      if (row['mime'] === 'application/zip') return false;
      return wanted === null || (typeof id === 'string' && wanted.has(id));
    });
    manifestTables.push(writeTable(archive, 'kernel', filesTable, rows));
    rowCount += rows.length;
    for (const row of rows) {
      const id = row['id'];
      if (typeof id !== 'string') continue;
      const stored = await files.read(ctx, id); // verifies the hash: a damaged file stops the export
      const path = `dateien/${id}-${safeName(stored.ref.name)}`;
      const entry = archive.add(path, stored.bytes);
      kept.push({ ...entry, id, name: stored.ref.name, mime: stored.ref.mime });
    }
  }

  const documents: ExportManifest['documents'] = [];
  const skippedDocuments: string[] = [];
  if (taxYear !== null) {
    for (const source of sources) {
      if (!source.yearDocuments) continue;
      try {
        for (const document of await source.yearDocuments(ctx, taxYear)) {
          const entry = archive.add(`unterlagen/${safeName(document.name)}`, document.bytes);
          documents.push({ ...entry, mime: document.mime });
        }
      } catch (error) {
        if (error instanceof ArchiveTooLargeError) throw error;
        // A document that cannot be rendered (company data incomplete …) does not stop the rest;
        // the manifest says which source is missing.
        skippedDocuments.push(source.key);
      }
    }
  }
  const readme = archive.add('LIESMICH.txt', encode(readmeText(kind, taxYear)));
  documents.push({ ...readme, mime: 'text/plain' });

  const manifest: ExportManifest = {
    format: 'billjack-export',
    version: 1,
    kind,
    year: taxYear,
    createdAt: ctx.clock.now().toISOString(),
    tables: manifestTables,
    files: kept,
    documents,
    skippedDocuments,
  };
  archive.add('manifest.json', encode(`${JSON.stringify(manifest, null, 2)}\n`));
  return {
    bytes: createZip(archive.entries, ctx.clock.now()),
    manifest,
    tableCount: manifestTables.length,
    rowCount,
    fileCount: kept.length,
  };
}

function writeTable(
  archive: Archive,
  module: string,
  table: ExportTable,
  rows: readonly ExportRow[],
): ExportManifest['tables'][number] {
  const header = exportColumnNames(table);
  const csv = csvDocument(
    header,
    rows.map((row) => header.map((name) => csvValueOf(row[name] ?? null))),
  );
  const base = `daten/${module}/${table.name}`;
  return {
    module,
    name: table.name,
    rows: rows.length,
    csv: archive.add(`${base}.csv`, encode(csv)),
    json: archive.add(`${base}.json`, encode(`${JSON.stringify(rows, null, 2)}\n`)),
  };
}

function readmeText(kind: ExportKind, year: number | null): string {
  const lines =
    kind === 'full'
      ? [
          'BillJack – Gesamtexport',
          '',
          'daten/      Jede Tabelle als CSV (Semikolon, UTF-8) und als JSON.',
          'dateien/    Jede gespeicherte Datei genau einmal (Rechnungs-PDFs, Belege, Bankdateien).',
          'manifest.json  Liste aller Einträge mit SHA-256 und Zeilenzahlen.',
        ]
      : [
          `BillJack – Unterlagen für die Steuerberatung, Jahr ${String(year)}`,
          '',
          'daten/        Rechnungen, Belege, Bankbewegungen, Zuordnungen (Journal) des Jahres –',
          '              und alles, worauf sie verweisen: Rechnungen und Belege, die im Jahr',
          '              bezahlt wurden, Bankbewegungen, Kategorien, Kontakte und Konten.',
          'dateien/      Die Dateien dazu: Rechnungs-PDFs, Belegdateien und Bankdateien.',
          'unterlagen/   EÜR und Anlagenverzeichnis als PDF, Hilfsdatei für ELSTER.',
          'manifest.json  Liste aller Einträge mit SHA-256 und Zeilenzahlen.',
        ];
  return `${lines.join('\r\n')}\r\n\r\nNicht enthalten: Passwörter, Sitzungen, zweite Faktoren, Schlüssel und Zugangsdaten.\r\nIn CSV-Zellen sind Texte, die mit = + - @ beginnen, mit einem vorangestellten ' entschärft.\r\n`;
}
