// CSV for people and spreadsheets: the one place that writes cells (docs/security.md §6).
// A cell that starts with `=`, `+`, `-`, `@`, a tab or a carriage return would be read as a
// formula by a spreadsheet: it is defused with a leading `'`. Numbers and dates are not text of
// the user – they are written by `csvNumber` / as plain digits and stay real values.

/** `12345` → `123,45`, `-500` → `-5,00` – for spreadsheets, without currency sign. */
export function decimal(cents: number): string {
  const absolute = Math.abs(cents);
  const euros = String(Math.trunc(absolute / 100));
  const rest = String(absolute % 100).padStart(2, '0');
  return `${cents < 0 ? '-' : ''}${euros},${rest}`;
}

const FORMULA_START = /^[=+\-@\t\r]/u;

export type CsvDelimiter = ';' | ',';

/** A cell must be quoted when it holds the delimiter of its table, a quote or a line break. */
const NEEDS_QUOTES: Readonly<Record<CsvDelimiter, RegExp>> = {
  ';': /[;"\r\n]/u,
  ',': /[,"\r\n]/u,
};

/** One text cell of the user: defused when it could be read as a formula, quoted when needed. */
export function csvCell(value: string, delimiter: CsvDelimiter = ';'): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return NEEDS_QUOTES[delimiter].test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** A number this code formatted itself (`-12,50`, `1234`): stays a number, even when negative. */
const NUMBER = /^-?\d+(,\d+)?$/u;

/**
 * A cell that holds a number the code wrote (`decimal(…)`, a count). The text of the user must
 * never go through here: anything that is not plainly a number is written as `csvCell` text.
 */
export function csvNumber(value: string, delimiter: CsvDelimiter = ';'): string {
  if (!NUMBER.test(value)) return csvCell(value, delimiter);
  // The decimal comma would split the cell in a comma-separated table.
  return delimiter === ',' && value.includes(',') ? `"${value}"` : value;
}

/** A cell of a table: text of the user, or a number the code formatted. */
export type CsvValue = string | { readonly number: string };

export interface CsvOptions {
  /** `;` (default, German spreadsheets) or `,`. */
  readonly delimiter?: CsvDelimiter;
  /** UTF-8 byte order mark so spreadsheets read the umlauts right (default `true`). */
  readonly bom?: boolean;
}

/** A whole table: a header line (text, never numbers) and the rows, lines ended by CRLF. */
export function csvDocument(
  header: readonly string[],
  rows: readonly (readonly CsvValue[])[],
  options: CsvOptions = {},
): string {
  const delimiter = options.delimiter ?? ';';
  const writeCell = (cell: CsvValue): string =>
    typeof cell === 'string' ? csvCell(cell, delimiter) : csvNumber(cell.number, delimiter);
  const lines = [
    header.map((cell) => csvCell(cell, delimiter)).join(delimiter),
    ...rows.map((row) => row.map(writeCell).join(delimiter)),
  ];
  return `${options.bom === false ? '' : '\uFEFF'}${lines.join('\r\n')}\r\n`;
}
