// A CSV reader after RFC 4180 (R-BANK-01): quoted fields, doubled quotes, commas and line breaks
// inside quotes, `\r\n` and `\n`. No dependency, no `node:` import – it also runs in the browser.
// What it reads is data: nothing here interprets the text of a field.

export interface CsvRecord {
  /** Line of the file where the record starts, the first line being 1. */
  readonly line: number;
  /** The record as written in the file, without its line break. */
  readonly raw: string;
  readonly fields: readonly string[];
  /** The file ended inside a quoted field: the record is incomplete. */
  readonly unterminated: boolean;
}

const BOM = '\uFEFF';

/** Reads all records; empty lines are skipped, a BOM at the very start is dropped. */
export function readCsv(input: string, delimiter = ','): CsvRecord[] {
  const text = input.startsWith(BOM) ? input.slice(1) : input;
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = '';
  let inQuotes = false;
  let wasQuoted = false;
  let start = 0;
  let startLine = 1;
  let line = 1;

  const finish = (end: number, unterminated: boolean): void => {
    const raw = text.slice(start, end);
    if (raw.trim() !== '' || fields.length > 0 || unterminated) {
      fields.push(field);
      records.push({ line: startLine, raw, fields, unterminated });
    }
    fields = [];
    field = '';
    wasQuoted = false;
  };

  let index = 0;
  while (index < text.length) {
    const char = text.charAt(index);
    if (inQuotes) {
      if (char === '"') {
        if (text.charAt(index + 1) === '"') {
          field += '"';
          index += 2;
          continue;
        }
        inQuotes = false;
      } else {
        if (char === '\n') line += 1;
        field += char;
      }
      index += 1;
      continue;
    }
    if (char === '"' && field === '' && !wasQuoted) {
      inQuotes = true;
      wasQuoted = true;
      index += 1;
    } else if (char === delimiter) {
      fields.push(field);
      field = '';
      wasQuoted = false;
      index += 1;
    } else if (char === '\n' || (char === '\r' && text.charAt(index + 1) === '\n')) {
      finish(index, false);
      index += char === '\r' ? 2 : 1;
      line += 1;
      start = index;
      startLine = line;
    } else {
      field += char;
      index += 1;
    }
  }
  if (start < text.length || inQuotes) finish(text.length, inQuotes);
  return records;
}
