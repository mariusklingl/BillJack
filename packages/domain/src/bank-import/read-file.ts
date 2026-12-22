// A whole bank file: header check (R-BANK-01) and every line read by the profile.
import type { ImportRowProblem } from '@billjack/contracts';
import { readCsv } from './csv.ts';
import type { ImportProfile, ParsedMovement } from './profile.ts';

export type ReadRow =
  | {
      readonly ok: true;
      readonly line: number;
      readonly rawText: string;
      readonly columns: readonly string[];
      /** Column name → value as delivered (R-BANK-05). */
      readonly raw: Readonly<Record<string, string>>;
      readonly movement: ParsedMovement;
    }
  | {
      readonly ok: false;
      readonly line: number;
      readonly rawText: string;
      readonly problem: ImportRowProblem;
      readonly value: string | null;
    };

export type ReadFileResult =
  /** The header is not the profile's: the whole file is refused. */
  | {
      readonly ok: false;
      readonly reason: 'empty' | 'header';
      readonly expected: readonly string[];
      readonly found: readonly string[];
    }
  | { readonly ok: true; readonly rows: ReadRow[] };

/** True if the header line has exactly the expected columns in the expected order. */
export function headerMatches(profile: ImportProfile, found: readonly string[]): boolean {
  return (
    found.length === profile.header.length &&
    profile.header.every((name, index) => found[index] === name)
  );
}

export function readImportFile(profile: ImportProfile, text: string): ReadFileResult {
  const [head, ...records] = readCsv(text);
  if (!head) return { ok: false, reason: 'empty', expected: profile.header, found: [] };
  if (!headerMatches(profile, head.fields)) {
    return { ok: false, reason: 'header', expected: profile.header, found: head.fields };
  }
  const rows = records.map((record): ReadRow => {
    if (record.unterminated) {
      return {
        ok: false,
        line: record.line,
        rawText: record.raw,
        problem: 'column_count',
        value: String(record.fields.length),
      };
    }
    const result = profile.parseRow(record.fields);
    if (!result.ok) {
      return {
        ok: false,
        line: record.line,
        rawText: record.raw,
        problem: result.problem,
        value: result.value,
      };
    }
    const raw: Record<string, string> = {};
    profile.header.forEach((name, index) => {
      raw[name] = record.fields[index] ?? '';
    });
    return {
      ok: true,
      line: record.line,
      rawText: record.raw,
      columns: record.fields,
      raw,
      movement: result.movement,
    };
  });
  return { ok: true, rows };
}
