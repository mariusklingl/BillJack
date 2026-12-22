// An import profile says how one bank's CSV export is read (R-BANK-01). More banks are more
// profiles; the rest of the import does not change (BNK-08).
import type { ImportRowProblem, OriginalAmount, TransactionType } from '@billjack/contracts';

/** One line of a file, read and normalized. Texts are `null` when empty. */
export interface ParsedMovement {
  readonly bookingDate: string;
  readonly valueDate: string | null;
  readonly counterpartyName: string | null;
  /** Normalized; `null` when missing or not a valid IBAN. */
  readonly counterpartyIban: string | null;
  readonly type: TransactionType;
  readonly reference: string | null;
  /** Signed, never 0. */
  readonly amountCents: number;
  readonly original: OriginalAmount | null;
}

export type RowResult =
  | { readonly ok: true; readonly movement: ParsedMovement }
  | {
      readonly ok: false;
      readonly problem: ImportRowProblem;
      /** The offending value; for `column_count` the number of columns found. */
      readonly value: string | null;
    };

export interface ImportProfile {
  readonly id: 'n26_csv';
  /** The expected header line: exactly these columns in exactly this order. */
  readonly header: readonly string[];
  parseRow(columns: readonly string[]): RowResult;
}
