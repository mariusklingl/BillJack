// Bank import in two steps (BNK-02, BNK-03, BNK-08; R-BANK-01 … R-BANK-06). The preview reads and
// counts and writes nothing – not even the file. The confirmation stores the file, the import and
// the new lines in one transaction, with the account row locked so that two imports into the same
// account run one after the other and the count of R-BANK-03 stays right.
//
// Three formats take the same way: the CSV of a bank profile (`n26_csv`), the ISO 20022 statement
// `camt053` and the CSV of any bank read with the account's column mapping (`custom_csv`).
// The account's import profile decides which one it expects; the content of the file
// decides what it is, and a file of the other format is refused as a whole.
//
// What stands in the file is data: it is never run, never treated as a formula and never written to
// a log, an event or the audit log.
import { createHash } from 'node:crypto';
import {
  bankCsvMappingSchema,
  bankingEvents,
  idSchema,
  MAX_CSV_COLUMNS,
  MAX_IMPORT_BYTES,
  MAX_IMPORT_ROWS,
  normalizeIban,
  type BankCsvMapping,
  type BankImport,
  type ImportProfile as ImportProfileId,
  type importInvalidRowSchema,
  type ImportPreview,
} from '@billjack/contracts';
import {
  accountBalance,
  decodeCsvBytes,
  fingerprintInput,
  headerSignatureInput,
  importProfileOf,
  isZipArchive,
  planImport,
  readCamt053,
  readImportFile,
  readMappedCsv,
  retainUntil,
  sequenceRows,
  sniffBankFile,
  splitCsvTable,
  transactionSearchText,
  type CamtRefusal,
  type CamtStatement,
  type ImportProfile,
  type ParsedMovement,
} from '@billjack/domain';
import { z } from 'zod';
import { AppError, files, notFound, type Ctx } from '../../kernel/index.ts';
import { bankError, invalidField } from './errors.ts';
import * as repo from './repo.ts';

type ImportInvalidRow = z.output<typeof importInvalidRowSchema>;

export interface Upload {
  readonly bytes: Uint8Array;
  readonly name: string;
}

// ── the file ────────────────────────────────────────────────────────────────────────────────

function hasControlCharacter(text: string): boolean {
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    const allowed = code === 9 || code === 10 || code === 12 || code === 13;
    if ((code < 32 && !allowed) || code === 127) return true;
  }
  return false;
}

const unreadable = (message: string): AppError => bankError(422, 'BANK_IMPORT_UNREADABLE', message);
const unsupportedType = (): AppError =>
  new AppError(415, 'UNSUPPORTED_FILE_TYPE', 'File type not allowed');

/**
 * The file as text: UTF-8, or for a `custom_csv` mapping the mapping's encoding. A ZIP archive,
 * an empty file and control characters are refused.
 */
function decodeText(bytes: Uint8Array, encoding: 'utf-8' | 'windows-1252' = 'utf-8'): string {
  // A packed statement is the most common wrong upload: say so instead of "not UTF-8".
  if (isZipArchive(bytes)) {
    throw bankError(422, 'BANK_IMPORT_ARCHIVE', 'The file is a ZIP archive; unpack it first');
  }
  let text: string;
  if (encoding === 'utf-8') {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      throw unreadable('The file is not UTF-8 text');
    }
  } else {
    text = decodeCsvBytes(bytes, encoding) ?? '';
  }
  if (text.trim() === '' || hasControlCharacter(text)) {
    throw unreadable('The file is not a text file');
  }
  return text;
}

const formatMismatch = (expected: ImportProfileId, found: 'csv' | 'camt053'): AppError =>
  bankError(422, 'BANK_IMPORT_FORMAT_MISMATCH', 'The file is not in the format of the account', {
    expected,
    found,
  });

// The same rules as the kernel's file check (`kernel/files/content-type.ts`), so a preview never
// accepts what the confirmation refuses. A CSV that begins like a document (`<…`) is no CSV;
// markup inside a cell is text – whoever writes `<script>` into a payment reference must not make
// the statement unimportable. An XML file must begin like XML and carry no active markup.
const ACTIVE_MARKUP = /<\s*(script|html|body|iframe|svg|object|embed)\b|<!doctype/iu;
const XML_START = /^<(\?xml\s|[A-Za-z_])/u;

const sha256Hex = (data: Uint8Array | string): string =>
  createHash('sha256').update(data).digest('hex');

/** The last path segment without control characters – shown to people, never used as a path. */
function displayName(name: string, fallback: string): string {
  const segment = name.split(/[/\\]/u).at(-1) ?? '';
  const cleaned = [...segment]
    .filter((char) => (char.codePointAt(0) ?? 0) >= 32)
    .join('')
    .trim();
  return [...(cleaned === '' ? fallback : cleaned)].slice(0, 200).join('');
}

const truncate = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

// ── account ─────────────────────────────────────────────────────────────────────────────────

/** A stored column mapping, read back and checked against the contract. */
export interface StoredMapping {
  readonly id: string;
  readonly mapping: BankCsvMapping;
  readonly header: readonly string[];
  readonly headerSignature: string;
}

/**
 * What the account expects: the CSV of a bank profile, a camt.053 statement, or a CSV read with
 * the account's column mapping.
 */
type Format =
  | { readonly kind: 'csv'; readonly id: ImportProfileId; readonly profile: ImportProfile }
  | { readonly kind: 'camt'; readonly id: 'camt053' }
  | { readonly kind: 'custom'; readonly id: 'custom_csv'; readonly mapping: StoredMapping };

/** The stored row as a mapping; a row that no longer fits the contract is a bug, not user input. */
export function storedMappingOf(row: repo.MappingRow): StoredMapping {
  return {
    id: row.id,
    mapping: bankCsvMappingSchema.parse(row.mapping),
    header: z.array(z.string()).parse(row.header),
    headerSignature: row.headerSignature,
  };
}

async function formatOf(ctx: Ctx, account: repo.AccountRow): Promise<Format | null> {
  if (account.kind !== 'bank' || account.importProfile === null) return null;
  if (account.importProfile === 'camt053') return { kind: 'camt', id: 'camt053' };
  if (account.importProfile === 'custom_csv') {
    const current = await repo.findCurrentMapping(ctx, account.id);
    if (!current) {
      throw bankError(409, 'BANK_IMPORT_MAPPING_MISSING', 'The account has no column mapping yet');
    }
    return { kind: 'custom', id: 'custom_csv', mapping: storedMappingOf(current.row) };
  }
  const profile = importProfileOf(account.importProfile);
  return profile ? { kind: 'csv', id: account.importProfile, profile } : null;
}

async function importableAccount(
  ctx: Ctx,
  accountId: string,
  lock: boolean,
): Promise<{ account: repo.AccountRow; format: Format }> {
  const account = await repo.findAccount(ctx, accountId, { lock });
  if (!account) throw notFound('Account');
  if (account.archivedAt !== null) {
    throw bankError(409, 'BANK_ACCOUNT_ARCHIVED', 'The account is archived');
  }
  const format = await formatOf(ctx, account);
  if (!format) {
    throw bankError(409, 'BANK_ACCOUNT_NOT_IMPORTABLE', 'This account takes no bank file');
  }
  return { account, format };
}

// ── reading (one way per format) ────────────────────────────────────────────────────────────

/** A readable line of either format, before its running number is known. */
interface ReadLine {
  /** CSV: line in the file; CAMT: number of the entry. */
  readonly line: number;
  readonly fingerprint: string;
  readonly bookingDate: string;
  readonly amountCents: number;
  readonly movement: ParsedMovement;
  readonly raw: Readonly<Record<string, string>>;
  readonly bankTxId: string | null;
  readonly endToEndId: string | null;
  readonly mandateRef: string | null;
}

interface ReadFile {
  readonly lines: ReadLine[];
  readonly invalid: ImportInvalidRow[];
  readonly rowsTotal: number;
  readonly statement: CamtStatement | null;
}

/** A shortened copy of the header for the error message: attacker-controlled text stays small. */
const shortHeader = (columns: readonly string[]): string[] =>
  columns.slice(0, 30).map((column) => truncate(column, 60));

const invalidRow = (
  line: number,
  problem: ImportInvalidRow['problem'],
  value: string | null,
  raw: string,
) => ({
  line,
  problem,
  value: value === null ? null : truncate(value, 120),
  raw: truncate(raw, 500),
});

function readCsvFile(format: Format & { kind: 'csv' }, text: string): ReadFile {
  const sniffed = sniffBankFile(text);
  if (sniffed.kind === 'camt053') throw formatMismatch(format.id, 'camt053');
  if (text.trimStart().startsWith('<')) throw unsupportedType();
  const read = readImportFile(format.profile, text);
  if (!read.ok) {
    if (read.reason === 'empty') throw unreadable('The file has no lines');
    throw bankError(422, 'BANK_IMPORT_HEADER_MISMATCH', 'The header does not match the profile', {
      expected: [...read.expected],
      found: shortHeader(read.found),
    });
  }
  if (read.rows.length === 0) throw unreadable('The file has no line besides the header');
  if (read.rows.length > MAX_IMPORT_ROWS) {
    throw bankError(422, 'BANK_IMPORT_TOO_MANY_ROWS', 'The file has too many lines', {
      maxRows: MAX_IMPORT_ROWS,
    });
  }
  const lines: ReadLine[] = [];
  const invalid: ImportInvalidRow[] = [];
  for (const row of read.rows) {
    if (row.ok) {
      lines.push({
        line: row.line,
        fingerprint: sha256Hex(fingerprintInput(row.columns)),
        bookingDate: row.movement.bookingDate,
        amountCents: row.movement.amountCents,
        movement: row.movement,
        raw: row.raw,
        bankTxId: null,
        endToEndId: null,
        mandateRef: null,
      });
    } else {
      invalid.push(invalidRow(row.line, row.problem, row.value, row.rawText));
    }
  }
  return { lines, invalid, rowsTotal: read.rows.length, statement: null };
}

// ── `custom_csv` ──

/** SHA-256 over the normalized header cells (trimmed, lower case, in order). */
export const headerSignatureOf = (header: readonly string[]): string =>
  sha256Hex(headerSignatureInput(header));

/** Header cells kept for display: at most 200 characters each. */
export const storedHeader = (header: readonly string[]): string[] =>
  header.map((cell) => truncate(cell, 200));

/** Checks before the content is read: no ZIP, text in the encoding, no markup, no camt.053. */
function customCsvText(id: ImportProfileId, mapping: BankCsvMapping, bytes: Uint8Array): string {
  const text = decodeText(bytes, mapping.file.encoding);
  if (sniffBankFile(text).kind === 'camt053') throw formatMismatch(id, 'camt053');
  if (text.trimStart().startsWith('<')) throw unsupportedType();
  return text;
}

const rowUnreadable = (
  header: readonly string[],
  line: number,
  column: number | null,
  problem: ImportInvalidRow['problem'],
): AppError =>
  bankError(422, 'BANK_IMPORT_ROW_UNREADABLE', 'A line of the file cannot be read', {
    line,
    column: column === null ? null : column + 1,
    columnName: column === null ? null : truncate(header[column] ?? '', 60),
    problem,
  });

/**
 * Reads a whole `custom_csv` file with a mapping (R-BANK-01): all or nothing. With `stored` the
 * header must match the stored signature (an import); without it the file is the one a new mapping
 * is made from (saving a mapping). Returns the lines and the header as written in the file.
 */
export function readCustomCsv(
  mapping: BankCsvMapping,
  bytes: Uint8Array,
  stored: StoredMapping | null,
): ReadFile & { readonly header: readonly string[] } {
  const text = customCsvText('custom_csv', mapping, bytes);
  if (stored !== null) {
    const split = splitCsvTable(text, mapping.file);
    const found = split.ok ? split.table.header : [];
    if (headerSignatureOf(found) !== stored.headerSignature) {
      throw bankError(
        422,
        'BANK_IMPORT_HEADER_MISMATCH',
        'The header does not match the stored mapping',
        { expected: [...stored.header], found: shortHeader(found) },
      );
    }
  }
  const read = readMappedCsv(text, mapping);
  if (!read.ok) {
    if (read.reason === 'header_missing') {
      throw unreadable('The file has no header line at the mapped position');
    }
    if (read.reason === 'columns_outside') {
      throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
        issues: read.paths.map((path) => ({
          path: `mapping.${path}`,
          message: 'The file has no such column',
        })),
      });
    }
    const header = splitCsvTable(text, mapping.file);
    throw rowUnreadable(header.ok ? header.table.header : [], read.line, read.column, read.problem);
  }
  if (read.header.length > MAX_CSV_COLUMNS) throw unreadable('The file has too many columns');
  if (read.lines.length === 0) throw unreadable('The file has no line besides the header');
  if (read.lines.length > MAX_IMPORT_ROWS) {
    throw bankError(422, 'BANK_IMPORT_TOO_MANY_ROWS', 'The file has too many lines', {
      maxRows: MAX_IMPORT_ROWS,
    });
  }
  const lines: ReadLine[] = [];
  const invalid: ImportInvalidRow[] = [];
  for (const line of read.lines) {
    if (line.result.ok) {
      lines.push({
        line: line.line,
        fingerprint: sha256Hex(fingerprintInput(line.result.fingerprintColumns)),
        bookingDate: line.result.movement.bookingDate,
        amountCents: line.result.movement.amountCents,
        movement: line.result.movement,
        raw: line.raw,
        bankTxId: null,
        endToEndId: null,
        mandateRef: null,
      });
    } else {
      // Only a line with 0 gets here: shown as not imported, never left out silently.
      const column = line.result.column;
      const value = column === null ? null : (Object.values(line.raw)[column] ?? null);
      invalid.push(invalidRow(line.line, line.result.problem, value, line.rawText));
    }
  }
  return { lines, invalid, rowsTotal: read.lines.length, statement: null, header: read.header };
}

const CAMT_REFUSALS: Readonly<Record<CamtRefusal, () => AppError>> = {
  xml_invalid: () =>
    bankError(422, 'BANK_IMPORT_XML_INVALID', 'The file is no well-formed, safe statement'),
  format_unsupported: () =>
    bankError(422, 'BANK_IMPORT_FORMAT_UNSUPPORTED', 'Not a camt.053 statement of a known version'),
  too_many_entries: () =>
    bankError(422, 'BANK_IMPORT_TOO_MANY_ROWS', 'The file has too many entries', {
      maxRows: MAX_IMPORT_ROWS,
    }),
  account_missing: () =>
    bankError(422, 'BANK_IMPORT_ACCOUNT_MISMATCH', 'The statement names no IBAN'),
  several_accounts: () =>
    bankError(422, 'BANK_IMPORT_ACCOUNT_MISMATCH', 'The file holds statements of several accounts'),
  currency: () =>
    bankError(422, 'BANK_IMPORT_CURRENCY_UNSUPPORTED', 'Only statements in EUR can be imported'),
};

function readCamtFile(account: repo.AccountRow, text: string): ReadFile {
  const sniffed = sniffBankFile(text);
  if (sniffed.kind === 'text') throw formatMismatch('camt053', 'csv');
  // A DTD is refused as unsafe XML before the kernel's markup rule would call it a wrong type.
  if (/<!DOCTYPE|<!ENTITY/iu.test(text)) throw CAMT_REFUSALS.xml_invalid();
  if (!XML_START.test(text.trimStart()) || ACTIVE_MARKUP.test(text)) throw unsupportedType();

  const result = readCamt053(text, { maxEntries: MAX_IMPORT_ROWS });
  if (!result.ok) throw CAMT_REFUSALS[result.reason]();
  const { statement } = result;
  if (account.iban !== null && normalizeIban(account.iban) !== statement.iban) {
    throw bankError(422, 'BANK_IMPORT_ACCOUNT_MISMATCH', 'The statement is of another account');
  }
  const lines: ReadLine[] = [];
  const invalid: ImportInvalidRow[] = [];
  for (const entry of statement.entries) {
    if (entry.ok) {
      lines.push({
        line: entry.index,
        fingerprint: sha256Hex(fingerprintInput(entry.fingerprintColumns)),
        bookingDate: entry.movement.bookingDate,
        amountCents: entry.movement.amountCents,
        movement: entry.movement,
        raw: entry.raw,
        bankTxId: entry.bankReference,
        endToEndId: entry.endToEndId,
        mandateRef: entry.mandateRef,
      });
    } else {
      invalid.push(invalidRow(entry.index, entry.problem, entry.value, entry.rawText));
    }
  }
  return { lines, invalid, rowsTotal: statement.entries.length, statement };
}

// ── planning (shared by preview and confirmation) ───────────────────────────────────────────

interface Line extends ReadLine {
  readonly seq: number;
}

interface Analysis {
  readonly sha256: string;
  /** Not stored yet by fingerprint (R-BANK-03). */
  readonly fresh: Line[];
  /** Stored already. */
  readonly existing: Line[];
  readonly invalid: ImportInvalidRow[];
  readonly rowsTotal: number;
  readonly period: { from: string; to: string } | null;
  readonly statement: CamtStatement | null;
  /** Last booking day imported in another format; fresh lines up to it may be there already. */
  readonly possibleThrough: string | null;
}

async function analyze(
  ctx: Ctx,
  account: repo.AccountRow,
  format: Format,
  upload: Upload,
): Promise<Analysis> {
  const read =
    format.kind === 'custom'
      ? readCustomCsv(format.mapping.mapping, upload.bytes, format.mapping)
      : format.kind === 'csv'
        ? readCsvFile(format, decodeText(upload.bytes))
        : readCamtFile(account, decodeText(upload.bytes));
  const lines = sequenceRows(read.lines);
  const stored = await repo.storedCounts(
    ctx,
    account.id,
    lines.map((line) => line.fingerprint),
  );
  const plan = planImport(lines, stored);
  return {
    sha256: sha256Hex(upload.bytes),
    fresh: plan.fresh,
    existing: plan.existing,
    invalid: read.invalid,
    rowsTotal: read.rowsTotal,
    period: read.statement?.period ?? plan.period,
    statement: read.statement,
    possibleThrough: await repo.lastBookingDateOfOtherProfiles(
      ctx,
      account.id,
      format.id,
      format.kind === 'custom' ? format.mapping.id : null,
    ),
  };
}

interface Selection {
  /** The lines that will be stored. */
  readonly taken: Line[];
  /** Possibly there already (a change of format) and not chosen: left out. */
  readonly held: Line[];
  readonly inCents: number;
  readonly outCents: number;
}

/**
 * Splits the fresh lines: those up to the last day imported in another format are left out unless
 * `include` names them (they may already be there under another fingerprint).
 */
function select(analysis: Analysis, include: ReadonlySet<number>): Selection {
  const taken: Line[] = [];
  const held: Line[] = [];
  let inCents = 0;
  let outCents = 0;
  const through = analysis.possibleThrough;
  for (const line of analysis.fresh) {
    if (through !== null && line.bookingDate <= through && !include.has(line.line)) {
      held.push(line);
      continue;
    }
    taken.push(line);
    if (line.amountCents > 0) inCents += line.amountCents;
    else outCents += line.amountCents;
  }
  return { taken, held, inCents, outCents };
}

/** The statement's closing balance becomes "Saldo laut Bank" unless the stored one is newer. */
function balanceUpdate(
  account: repo.AccountRow,
  statement: CamtStatement | null,
): { amountCents: number; date: string } | null {
  const closing = statement?.closingBalance ?? null;
  if (closing === null) return null;
  if (Math.abs(closing.amountCents) > 99_999_999_99) return null;
  if (account.bankBalanceDate !== null && closing.date < account.bankBalanceDate) return null;
  return closing;
}

// ── preview ─────────────────────────────────────────────────────────────────────────────────

const PREVIEW_ROWS = 500;
const PREVIEW_INVALID = 50;

const previewRow = (line: Line) => ({
  line: line.line,
  bookingDate: line.bookingDate,
  counterpartyName: line.movement.counterpartyName,
  reference: line.movement.reference,
  type: line.movement.type,
  amountCents: line.amountCents,
  original: line.movement.original,
});

const fallbackName = (format: Format): string =>
  format.kind === 'camt' ? 'kontoauszug.xml' : 'datei.csv';

/** `POST /imports/preview` – reads and counts; writes nothing. */
export async function previewImport(
  ctx: Ctx,
  accountId: string,
  upload: Upload,
): Promise<ImportPreview> {
  assertSize(upload.bytes.length);
  const { account, format } = await importableAccount(ctx, accountId, false);
  const analysis = await analyze(ctx, account, format, upload);
  const selection = select(analysis, new Set());

  const balanceBeforeCents = accountBalance(account.openingBalanceCents, [
    await repo.accountSum(ctx, account.id),
  ]);
  const newest = await repo.newestBookingDate(ctx, account.id);
  const filled = newest === null ? [] : selection.taken.filter((line) => line.bookingDate < newest);
  const dates = filled.map((line) => line.bookingDate).sort();
  const before = await repo.findImportByHash(ctx, account.id, analysis.sha256);
  // Newest first; lines of one day stay in the order of the file.
  const newRows = [...selection.taken]
    .sort((a, b) =>
      a.bookingDate === b.bookingDate
        ? a.line - b.line
        : b.bookingDate.localeCompare(a.bookingDate),
    )
    .slice(0, PREVIEW_ROWS);
  const statement = analysis.statement;

  return {
    sha256: analysis.sha256,
    fileName: displayName(upload.name, fallbackName(format)),
    profile: format.id,
    rowsTotal: analysis.rowsTotal,
    rowsNew: selection.taken.length,
    rowsDuplicate: analysis.existing.length + selection.held.length,
    rowsInvalid: analysis.invalid.length,
    period: analysis.period,
    inCents: selection.inCents,
    outCents: selection.outCents,
    balanceBeforeCents,
    balanceAfterCents: accountBalance(balanceBeforeCents, [selection.inCents, selection.outCents]),
    newRows: newRows.map(previewRow),
    invalidRows: analysis.invalid.slice(0, PREVIEW_INVALID),
    backfill:
      filled.length > 0 && dates[0] !== undefined && dates.at(-1) !== undefined
        ? { count: filled.length, from: dates[0], to: dates.at(-1) ?? dates[0] }
        : null,
    importedBefore: before
      ? { importId: before.id, importedAt: before.importedAt.toISOString() }
      : null,
    statement: statement
      ? {
          closingBalance: statement.closingBalance,
          updatesBankBalance: balanceUpdate(account, statement) !== null,
          pendingSkipped: statement.pendingSkipped,
          balancesAddUp: statement.balancesAddUp,
        }
      : null,
    possiblyExisting:
      selection.held.length > 0 && analysis.possibleThrough !== null
        ? {
            count: selection.held.length,
            through: analysis.possibleThrough,
            rows: [...selection.held]
              .sort((a, b) =>
                a.bookingDate === b.bookingDate
                  ? a.line - b.line
                  : a.bookingDate.localeCompare(b.bookingDate),
              )
              .slice(0, PREVIEW_ROWS)
              .map(previewRow),
          }
        : null,
  };
}

export function assertSize(size: number): void {
  if (size > MAX_IMPORT_BYTES) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'File too large', { maxBytes: MAX_IMPORT_BYTES });
  }
}

// ── confirmation ────────────────────────────────────────────────────────────────────────────

export function toBankImport(detail: repo.ImportDetailRow): BankImport {
  const { row } = detail;
  return {
    id: row.id,
    accountId: row.accountId,
    profile: row.profile,
    file: detail.file,
    rowsTotal: row.rowsTotal,
    rowsNew: row.rowsNew,
    rowsDuplicate: row.rowsDuplicate,
    rowsInvalid: row.rowsInvalid,
    period:
      row.periodFrom !== null && row.periodTo !== null
        ? { from: row.periodFrom, to: row.periodTo }
        : null,
    inCents: row.inCents,
    outCents: row.outCents,
    balanceBeforeCents: row.balanceBeforeCents,
    balanceAfterCents: row.balanceAfterCents,
    importedAt: row.importedAt.toISOString(),
    importedByName: detail.importedByName,
  };
}

/** The lines named in `include` (`3,7,12`); each must be one that is possibly there already. */
function includedLines(analysis: Analysis, include: string | undefined): Set<number> {
  const chosen = new Set((include ?? '').split(',').filter(Boolean).map(Number));
  if (chosen.size === 0) return chosen;
  const candidates = new Set(select(analysis, new Set()).held.map((line) => line.line));
  for (const line of chosen) {
    if (!candidates.has(line)) {
      throw invalidField('include', 'Only lines that are possibly there already can be included');
    }
  }
  return chosen;
}

/** `POST /imports` – the file must be the one that was previewed. */
export async function confirmImport(
  ctx: Ctx,
  accountId: string,
  expectedSha256: string,
  upload: Upload,
  include?: string,
): Promise<BankImport> {
  assertSize(upload.bytes.length);
  // The lock comes first: everything counted below is still true when the lines are written.
  const { account, format } = await importableAccount(ctx, accountId, true);
  if (sha256Hex(upload.bytes) !== expectedSha256) {
    throw bankError(409, 'BANK_IMPORT_FILE_CHANGED', 'This is not the file that was previewed');
  }
  const analysis = await analyze(ctx, account, format, upload);
  const selection = select(analysis, includedLines(analysis, include));

  const balanceBeforeCents = accountBalance(account.openingBalanceCents, [
    await repo.accountSum(ctx, account.id),
  ]);
  const stored = await files.store(ctx, {
    bytes: upload.bytes,
    originalName: displayName(upload.name, fallbackName(format)),
    allowedMimeTypes: [format.kind === 'camt' ? 'application/xml' : 'text/csv'],
  });
  const importId = await repo.insertImport(ctx, {
    accountId: account.id,
    fileId: stored.id,
    profile: format.id,
    mappingId: format.kind === 'custom' ? format.mapping.id : null,
    rowsTotal: analysis.rowsTotal,
    rowsNew: selection.taken.length,
    rowsDuplicate: analysis.existing.length + selection.held.length,
    rowsInvalid: analysis.invalid.length,
    periodFrom: analysis.period?.from ?? null,
    periodTo: analysis.period?.to ?? null,
    // R-BANK-07: several statements in one file cover their own periods, not the span of all.
    statementPeriods:
      analysis.statement?.periods && analysis.statement.periods.length > 1
        ? analysis.statement.periods.map((range) => ({ from: range.from, to: range.to }))
        : null,
    inCents: selection.inCents,
    outCents: selection.outCents,
    balanceBeforeCents,
    balanceAfterCents: accountBalance(balanceBeforeCents, [selection.inCents, selection.outCents]),
    // R-GOBD-04: 8 years from the end of the year of the import.
    retainUntil: retainUntil(ctx.clock.today()),
    importedAt: ctx.clock.now(),
  });
  await repo.insertTransactions(
    ctx,
    selection.taken.map((line) => ({
      accountId: account.id,
      importId,
      bookingDate: line.movement.bookingDate,
      valueDate: line.movement.valueDate,
      counterpartyName: line.movement.counterpartyName,
      counterpartyIban: line.movement.counterpartyIban,
      type: line.movement.type,
      reference: line.movement.reference,
      amountCents: line.movement.amountCents,
      bankTxId: line.bankTxId,
      endToEndId: line.endToEndId,
      mandateRef: line.mandateRef,
      originalAmountCents: line.movement.original?.amountCents ?? null,
      originalCurrency: line.movement.original?.currency ?? null,
      exchangeRate: line.movement.original?.exchangeRate ?? null,
      fingerprint: line.fingerprint,
      fingerprintSeq: line.seq,
      raw: line.raw,
      openCents: Math.abs(line.movement.amountCents),
      state: 'open' as const,
      note: null,
      searchText: transactionSearchText(line.movement),
    })),
  );
  await ctx.emit(
    bankingEvents.BankImported,
    {
      importId,
      accountId: account.id,
      rowsNew: selection.taken.length,
      rowsDuplicate: analysis.existing.length + selection.held.length,
      rowsInvalid: analysis.invalid.length,
      from: analysis.period?.from ?? null,
      to: analysis.period?.to ?? null,
      profile: format.id,
    },
    {
      entity: { type: 'bank_import', id: importId },
      summary: `Kontoauszug auf „${account.name}“ importiert: ${String(selection.taken.length)} neu, ${String(analysis.existing.length + selection.held.length)} vorhanden, ${String(analysis.invalid.length)} fehlerhaft`,
    },
  );
  await storeBankBalance(ctx, account, balanceUpdate(account, analysis.statement));
  const detail = await repo.findImport(ctx, importId);
  if (!detail) throw new Error('Import was not found after it was stored');
  return toBankImport(detail);
}

/** R-BANK-06: the closing balance of a statement as "Saldo laut Bank" – compared, never booked. */
async function storeBankBalance(
  ctx: Ctx,
  account: repo.AccountRow,
  balance: { amountCents: number; date: string } | null,
): Promise<void> {
  if (balance === null) return;
  if (
    account.bankBalanceCents === balance.amountCents &&
    account.bankBalanceDate === balance.date
  ) {
    return;
  }
  await repo.updateAccount(ctx, account.id, {
    bankBalanceCents: balance.amountCents,
    bankBalanceDate: balance.date,
  });
  await ctx.emit(
    bankingEvents.PaymentAccountUpdated,
    { accountId: account.id, fields: ['bankBalanceCents', 'bankBalanceDate'] },
    {
      entity: { type: 'payment_account', id: account.id },
      summary: `Saldo laut Bank für „${account.name}“ aus dem Kontoauszug übernommen`,
      diff: {
        bankBalanceCents: { from: account.bankBalanceCents, to: balance.amountCents },
        bankBalanceDate: { from: account.bankBalanceDate, to: balance.date },
      },
    },
  );
}

// ── history (BNK-03) ────────────────────────────────────────────────────────────────────────

const cursorSchema = z.object({ t: z.iso.datetime(), i: idSchema });

const invalidCursor = (): AppError =>
  new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
    issues: [{ path: 'cursor', message: 'Invalid cursor' }],
  });

function decodeCursor(raw: string): repo.ImportCursor {
  try {
    const parsed = cursorSchema.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    return { at: parsed.t, id: parsed.i };
  } catch {
    throw invalidCursor();
  }
}

export async function listImports(
  ctx: Ctx,
  query: { accountId?: string | undefined; cursor?: string | undefined; limit: number },
) {
  if (query.accountId && !(await repo.findAccount(ctx, query.accountId))) {
    throw notFound('Account');
  }
  const cursor = query.cursor ? decodeCursor(query.cursor) : null;
  const rows = await repo.listImports(ctx, { accountId: query.accountId }, cursor, query.limit + 1);
  const page = rows.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: page.map(toBankImport),
    ...(rows.length > query.limit && last
      ? {
          nextCursor: Buffer.from(
            JSON.stringify({ t: last.row.importedAt.toISOString(), i: last.row.id }),
          ).toString('base64url'),
        }
      : {}),
  };
}

export async function requireImport(ctx: Ctx, id: string): Promise<BankImport> {
  const detail = await repo.findImport(ctx, id);
  if (!detail) throw notFound('Import');
  return toBankImport(detail);
}

/** The stored original (BNK-03, R-BANK-05); the kernel checks its hash on reading. */
export async function readStoredImportFile(ctx: Ctx, id: string) {
  const detail = await repo.findImport(ctx, id);
  if (!detail) throw notFound('Import');
  return files.read(ctx, detail.file.id);
}
