// What the three kinds of CSV import share: the outcome of one line and the report.
import {
  IMPORT_REPORT_LINES,
  type CsvImportKind,
  type ImportLine,
  type ImportReason,
  type ImportReport,
  type LegacyInvoiceRow,
} from '@billjack/contracts';

export type LineResult =
  | { readonly outcome: 'create' }
  | { readonly outcome: 'duplicate'; readonly reason: ImportReason }
  | { readonly outcome: 'invalid'; readonly reason: ImportReason };

export interface Planned<Row> {
  readonly line: number;
  readonly result: LineResult;
  /** Only for `create`. */
  readonly row?: Row;
}

export const create = (): LineResult => ({ outcome: 'create' });
export const duplicate = (reason: ImportReason): LineResult => ({ outcome: 'duplicate', reason });
export const invalid = (reason: ImportReason): LineResult => ({ outcome: 'invalid', reason });

/** Lines of the report: line number, outcome, reason – never a cell. */
export function linesOf(planned: readonly Planned<unknown>[]): ImportLine[] {
  return planned.map(({ line, result }) => ({
    line,
    outcome: result.outcome,
    reason: result.outcome === 'create' ? null : result.reason,
  }));
}

export function reportOf(
  kind: CsvImportKind,
  planned: readonly Planned<unknown>[],
  extra: {
    readonly dryRun: boolean;
    readonly runId: string | null;
    readonly openSumCents?: number | null;
    readonly legacyRows?: readonly LegacyInvoiceRow[];
  },
): ImportReport {
  const lines = linesOf(planned);
  const count = (outcome: ImportLine['outcome']): number =>
    lines.filter((line) => line.outcome === outcome).length;
  return {
    kind,
    dryRun: extra.dryRun,
    totals: {
      rows: lines.length,
      create: count('create'),
      duplicate: count('duplicate'),
      invalid: count('invalid'),
    },
    // The lines the person has to look at (duplicates, invalid) come first when the list is cut.
    lines: [
      ...lines.filter((line) => line.outcome !== 'create'),
      ...lines.filter((line) => line.outcome === 'create'),
    ].slice(0, IMPORT_REPORT_LINES),
    truncated: lines.length > IMPORT_REPORT_LINES,
    openSumCents: extra.openSumCents ?? null,
    legacyRows: [...(extra.legacyRows ?? [])],
    runId: extra.runId,
  };
}
