// Profile `custom_csv` (R-BANK-01 … R-BANK-03): the CSV of any bank, read with a
// column mapping the user confirmed. All or nothing: a line that cannot be read makes the whole file
// fail, with line and column – never with the content of the cell. Amounts become integer cents
// from their text, without a float anywhere (R-GELD-01). No `node:` import: the web app runs the
// very same functions for the live preview of the mapping step.
import {
  isValidIban,
  normalizeIban,
  type BankCsvMapping,
  type CsvDateFormat,
  type CsvDecimalSeparator,
  type CsvEncoding,
  type ImportRowProblem,
} from '@billjack/contracts';
import { isIsoDate } from '../shared/iso-date.ts';
import { readCsv, type CsvRecord } from './csv.ts';
import { fingerprintInput } from './fingerprint.ts';
import type { ParsedMovement } from './profile.ts';

const BOM = '\uFEFF';

/** A whole amount above this (about one billion euros) is no bank line. */
const MAX_AMOUNT_CENTS = 99_999_999_99;

// ── text ────────────────────────────────────────────────────────────────────────────────────

/**
 * The bytes as text in the mapping's encoding; a UTF-8 byte order mark is dropped. `null` when
 * the bytes are not valid UTF-8 (Windows-1252 maps every byte and never fails).
 */
export function decodeCsvBytes(bytes: Uint8Array, encoding: CsvEncoding): string | null {
  try {
    const text = new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes);
    return text.startsWith(BOM) ? text.slice(1) : text;
  } catch {
    return null;
  }
}

/** Where the physical line `line` (counting from 1) begins; `null` past the end of the text. */
function offsetOfLine(text: string, line: number): number | null {
  let offset = 0;
  for (let current = 1; current < line; current += 1) {
    const next = text.indexOf('\n', offset);
    if (next < 0) return null;
    offset = next + 1;
  }
  return offset < text.length ? offset : null;
}

const isBlank = (fields: readonly string[]): boolean =>
  fields.every((field) => field.trim() === '');

export interface CsvTable {
  /** The header line as written. */
  readonly header: readonly string[];
  /** The lines between header and footer, blank lines left out; `line` counts in the file. */
  readonly records: readonly CsvRecord[];
}

export type SplitResult =
  | { readonly ok: true; readonly table: CsvTable }
  /** The file has no (non-blank) line at the header position. */
  | { readonly ok: false; readonly reason: 'header_missing' };

/**
 * Cuts the file at the header line: lines before it are skipped (whatever they hold), the last
 * `footerRows` non-blank lines are left out, and so are completely blank lines.
 */
export function splitCsvTable(text: string, file: BankCsvMapping['file']): SplitResult {
  const start = offsetOfLine(text, file.headerRow);
  if (start === null) return { ok: false, reason: 'header_missing' };
  const offset = file.headerRow - 1;
  const [head, ...rest] = readCsv(text.slice(start), file.delimiter).map((record): CsvRecord => ({
    ...record,
    line: record.line + offset,
  }));
  if (!head || head.line !== file.headerRow || isBlank(head.fields)) {
    return { ok: false, reason: 'header_missing' };
  }
  const records = rest.filter((record) => record.unterminated || !isBlank(record.fields));
  return {
    ok: true,
    table: {
      header: head.fields,
      records: records.slice(0, Math.max(0, records.length - file.footerRows)),
    },
  };
}

// ── header signature ────────────────────────────────────────────────────────────────────────

/** A header cell as it is compared: trimmed, NFC, lower case. */
export const normalizeHeaderCell = (cell: string): string =>
  cell.trim().normalize('NFC').toLowerCase();

/** The text the SHA-256 of a header is taken over; the order of the cells counts. */
export function headerSignatureInput(header: readonly string[]): string {
  return fingerprintInput(['custom_csv-header', ...header.map(normalizeHeaderCell)]);
}

/** True if both headers are the same after normalizing. */
export function sameHeader(a: readonly string[], b: readonly string[]): boolean {
  return (
    a.length === b.length &&
    a.every((cell, index) => normalizeHeaderCell(cell) === normalizeHeaderCell(b[index] ?? ''))
  );
}

/** The mapped columns, each with the path of the field it fills. */
export function mappedColumns(mapping: BankCsvMapping): [string, number][] {
  const { columns, amount } = mapping;
  const optional = (path: string, column: number | null): [string, number][] =>
    column === null ? [] : [[path, column]];
  return [
    ['columns.bookingDate', columns.bookingDate],
    ...optional('columns.valueDate', columns.valueDate),
    ...optional('columns.counterpartyName', columns.counterpartyName),
    ...optional('columns.counterpartyIban', columns.counterpartyIban),
    ...columns.reference.map((column, index): [string, number] => [
      `columns.reference.${String(index)}`,
      column,
    ]),
    ...optional('columns.currency', columns.currency),
    ...(amount.kind === 'signed'
      ? [['amount.column', amount.column] as [string, number]]
      : amount.kind === 'debit_credit'
        ? [
            ['amount.debit', amount.debit] as [string, number],
            ['amount.credit', amount.credit] as [string, number],
          ]
        : [
            ['amount.column', amount.column] as [string, number],
            ['amount.indicator', amount.indicator] as [string, number],
          ]),
  ];
}

/** Paths of the mapping whose column the header does not have. */
export function columnsOutsideHeader(mapping: BankCsvMapping, columnCount: number): string[] {
  return mappedColumns(mapping)
    .filter(([, column]) => column >= columnCount)
    .map(([path]) => path);
}

// ── cells ───────────────────────────────────────────────────────────────────────────────────

const DATE_PATTERNS: Readonly<Record<CsvDateFormat, RegExp>> = {
  'DD.MM.YYYY': /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/,
  'DD.MM.YY': /^(\d{1,2})\.(\d{1,2})\.(\d{2})$/,
  'YYYY-MM-DD': /^(\d{4})-(\d{2})-(\d{2})$/,
  'DD/MM/YYYY': /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/,
};

/** A date cell as `YYYY-MM-DD`, or `null` when it is no real date in that format. */
export function parseCsvDate(text: string, format: CsvDateFormat): string | null {
  const match = DATE_PATTERNS[format].exec(text.trim());
  if (!match) return null;
  const [, first = '', second = '', third = ''] = match;
  let year: string;
  let month: string;
  let day: string;
  if (format === 'YYYY-MM-DD') {
    [year, month, day] = [first, second, third];
  } else {
    [day, month] = [first, second];
    // Two-digit years: 00–69 → 2000–2069, 70–99 → 1970–1999.
    year = format === 'DD.MM.YY' ? `${Number(third) < 70 ? '20' : '19'}${third}` : third;
  }
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return isIsoDate(iso) ? iso : null;
}

const escape = (char: string): string => (char === '.' ? '\\.' : char);

/**
 * An amount cell in cents: an optional sign, digits – grouped in threes by the other separator or
 * not at all – and up to two decimals after `decimal`. `1.234,56` → 123456, `-0,5` → −50. More
 * decimals, letters, currency signs or anything else give `null`.
 */
export function parseCsvAmount(text: string, decimal: CsvDecimalSeparator): number | null {
  const group = escape(decimal === ',' ? '.' : ',');
  const pattern = new RegExp(
    `^([+-])?(\\d{1,3}(?:${group}\\d{3})+|\\d{1,13})(?:${escape(decimal)}(\\d{1,2}))?$`,
    'u',
  );
  const match = pattern.exec(text.trim());
  if (!match) return null;
  const [, sign, integer = '', fraction = ''] = match;
  const digits = integer.replace(/\D/gu, '');
  if (digits.length > 13) return null;
  const cents = Number(digits) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents > MAX_AMOUNT_CENTS) return null;
  return sign === '-' && cents !== 0 ? -cents : cents;
}

const textOrNull = (value: string | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
};

// ── one line ────────────────────────────────────────────────────────────────────────────────

export type MappedRowResult =
  | {
      readonly ok: true;
      readonly movement: ParsedMovement;
      /** The normalized fields the fingerprint is taken over (R-BANK-02). */
      readonly fingerprintColumns: readonly string[];
    }
  | {
      readonly ok: false;
      readonly problem: ImportRowProblem;
      /** The column (from 0) that cannot be read; `null` for the line as a whole. */
      readonly column: number | null;
    };

const fail = (problem: ImportRowProblem, column: number | null): MappedRowResult => ({
  ok: false,
  problem,
  column,
});

/** The signed amount of a line, or why it cannot be read. */
function readAmount(
  cell: (column: number) => string,
  mapping: BankCsvMapping,
): { cents: number } | { problem: ImportRowProblem; column: number } {
  const { amount, decimalSeparator: decimal } = mapping;
  if (amount.kind === 'signed') {
    const cents = parseCsvAmount(cell(amount.column), decimal);
    return cents === null ? { problem: 'amount_invalid', column: amount.column } : { cents };
  }
  if (amount.kind === 'debit_credit') {
    // Each side may be empty; its sign is not trusted (banks write "Soll" with and without minus).
    const side = (column: number): number | null | 'invalid' => {
      if (cell(column).trim() === '') return null;
      const cents = parseCsvAmount(cell(column), decimal);
      return cents === null ? 'invalid' : Math.abs(cents);
    };
    const debit = side(amount.debit);
    if (debit === 'invalid') return { problem: 'amount_invalid', column: amount.debit };
    const credit = side(amount.credit);
    if (credit === 'invalid') return { problem: 'amount_invalid', column: amount.credit };
    if (debit !== null && debit !== 0 && credit !== null && credit !== 0) {
      // Money out and money in on one line: which one is meant cannot be told.
      return { problem: 'amount_invalid', column: amount.credit };
    }
    return { cents: debit !== null && debit !== 0 ? -debit : (credit ?? 0) };
  }
  const cents = parseCsvAmount(cell(amount.column), decimal);
  if (cents === null || cents < 0) return { problem: 'amount_invalid', column: amount.column };
  const marker = normalizeMarker(cell(amount.indicator));
  if (marker === '') return { problem: 'credit_debit_invalid', column: amount.indicator };
  const out =
    amount.debitValues.some((value) => normalizeMarker(value) === marker) ||
    KNOWN_DEBIT_MARKERS.includes(marker);
  if (out) return { cents: cents !== 0 ? -cents : cents };
  // R-BANK-01: only a marker known to mean money in counts as such – an unknown one ("DR",
  // "Belastung" in a mapping that names only "S") must never turn money out into money in.
  if (!KNOWN_CREDIT_MARKERS.includes(marker)) {
    return { problem: 'credit_debit_invalid', column: amount.indicator };
  }
  return { cents };
}

/**
 * A marker as compared: lower case, without any white space, the typographic minus and dashes
 * written as "-". `" Soll "` → `soll`, `"D R"` → `dr`, `"−"` → `-`.
 */
export function normalizeMarker(value: string): string {
  return value
    .toLowerCase()
    .replace(/\s+/gu, '')
    .replace(/[\u2212\u2013\u2012]/gu, '-');
}

/**
 * R-BANK-01: markers that mean money out at every bank we know of (normalized). The mapping's
 * own `debitValues` count in addition.
 */
export const KNOWN_DEBIT_MARKERS: readonly string[] = [
  's',
  'soll',
  'd',
  'debit',
  'dr',
  'dbit',
  'belastung',
  'lastschrift',
  '-',
];

/** R-BANK-01: markers that mean money in (normalized). Every other marker is unreadable. */
export const KNOWN_CREDIT_MARKERS: readonly string[] = [
  'h',
  'haben',
  'c',
  'credit',
  'cr',
  'crdt',
  'gutschrift',
  '+',
];

const collapse = (value: string | null): string => (value ?? '').replace(/\s+/gu, ' ');

/**
 * One line read with the mapping. A line with more cells than the header is fine as long as the
 * extra cells are empty (a trailing delimiter); fewer or more filled cells are `column_count`.
 */
export function readMappedRow(
  fields: readonly string[],
  headerLength: number,
  mapping: BankCsvMapping,
): MappedRowResult {
  const extra = fields.slice(headerLength);
  if (fields.length < headerLength || !isBlank(extra)) return fail('column_count', null);
  const cell = (column: number): string => fields[column] ?? '';
  const { columns } = mapping;

  const bookingDate = parseCsvDate(cell(columns.bookingDate), mapping.dateFormat);
  if (bookingDate === null) return fail('booking_date_invalid', columns.bookingDate);
  let valueDate: string | null = null;
  if (columns.valueDate !== null && cell(columns.valueDate).trim() !== '') {
    valueDate = parseCsvDate(cell(columns.valueDate), mapping.dateFormat);
    if (valueDate === null) return fail('value_date_invalid', columns.valueDate);
  }
  if (columns.currency !== null && cell(columns.currency).trim().toUpperCase() !== 'EUR') {
    return fail('currency_invalid', columns.currency);
  }
  const amount = readAmount(cell, mapping);
  if ('problem' in amount) return fail(amount.problem, amount.column);
  const amountColumn =
    mapping.amount.kind === 'debit_credit' ? mapping.amount.debit : mapping.amount.column;
  if (amount.cents === 0) return fail('amount_zero', amountColumn);

  const counterpartyName =
    columns.counterpartyName === null ? null : textOrNull(cell(columns.counterpartyName));
  const ibanText =
    columns.counterpartyIban === null ? '' : normalizeIban(cell(columns.counterpartyIban));
  const reference = textOrNull(
    columns.reference
      .map((column) => cell(column).trim())
      .filter((part) => part !== '')
      .join(' '),
  );
  return {
    ok: true,
    movement: {
      bookingDate,
      valueDate,
      counterpartyName,
      counterpartyIban: ibanText !== '' && isValidIban(ibanText) ? ibanText : null,
      type: 'other',
      reference,
      amountCents: amount.cents,
      original: null,
    },
    // The read values, not the cells: the same line written a little differently (`1.234,50` /
    // `1234,5`, `05.01.27` / `05.01.2027`) is still the same line.
    fingerprintColumns: [
      'custom_csv',
      bookingDate,
      valueDate ?? '',
      String(amount.cents),
      collapse(counterpartyName),
      ibanText,
      collapse(reference),
    ],
  };
}

// ── the whole file ──────────────────────────────────────────────────────────────────────────

export interface MappedLine {
  /** Line of the file, counting from 1. */
  readonly line: number;
  readonly rawText: string;
  /** Header cell → value as delivered (R-BANK-05); a repeated header gets ` (2)`, ` (3)`, … */
  readonly raw: Readonly<Record<string, string>>;
  readonly result: MappedRowResult;
}

export type MappedReadResult =
  | { readonly ok: false; readonly reason: 'header_missing' }
  /** The mapping names a column the header does not have. */
  | { readonly ok: false; readonly reason: 'columns_outside'; readonly paths: readonly string[] }
  /** The first line that cannot be read: the whole file is refused. */
  | {
      readonly ok: false;
      readonly reason: 'row';
      readonly line: number;
      readonly column: number | null;
      readonly problem: ImportRowProblem;
    }
  | {
      readonly ok: true;
      readonly header: readonly string[];
      /** Readable lines, and lines with an amount of 0 (shown, not imported). */
      readonly lines: readonly MappedLine[];
    };

/** Unique keys for the raw record: `Betrag`, `Betrag (2)`, … */
function rawKeys(header: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return header.map((cell, index) => {
    const name = cell.trim() === '' ? `Spalte ${String(index + 1)}` : cell.trim();
    const count = (seen.get(name) ?? 0) + 1;
    seen.set(name, count);
    return count === 1 ? name : `${name} (${String(count)})`;
  });
}

/**
 * Every line of the file read with the mapping (R-BANK-01): all or nothing. A line with an amount
 * of 0 is not a movement; it is returned with `amount_zero` so that it is shown, not dropped.
 */
export function readMappedCsv(text: string, mapping: BankCsvMapping): MappedReadResult {
  const split = splitCsvTable(text, mapping.file);
  if (!split.ok) return split;
  const { header, records } = split.table;
  const outside = columnsOutsideHeader(mapping, header.length);
  if (outside.length > 0) return { ok: false, reason: 'columns_outside', paths: outside };
  const keys = rawKeys(header);
  const lines: MappedLine[] = [];
  for (const record of records) {
    const result: MappedRowResult = record.unterminated
      ? fail('column_count', null)
      : readMappedRow(record.fields, header.length, mapping);
    if (!result.ok && result.problem !== 'amount_zero') {
      return {
        ok: false,
        reason: 'row',
        line: record.line,
        column: result.column,
        problem: result.problem,
      };
    }
    const raw: Record<string, string> = {};
    keys.forEach((key, index) => {
      raw[key] = record.fields[index] ?? '';
    });
    lines.push({ line: record.line, rawText: record.raw, raw, result });
  }
  return { ok: true, header, lines };
}
