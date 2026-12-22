import { z } from 'zod';
import { idSchema, instantSchema } from './common.ts';
import { importRowProblemSchema } from './banking.ts';

// A column mapping for the CSV of any bank (BNK-08; R-BANK-01 … R-BANK-03).
// An account with the import profile `custom_csv` keeps its mapping as an append-only list: a
// changed mapping is a new row, the newest one is valid, and every import remembers the mapping
// it was read with. Routes under `/api/v1/bank/accounts/:id/import-mapping`: reading needs `read`,
// saving `write`; neither is open to API tokens (a mapping is a lasting setting).
//
// Columns are numbers counting from 0 in the order of the header line. The header itself is kept
// as a signature: a later file whose header differs is refused as a whole.

export const CSV_DELIMITERS = [';', ',', '\t'] as const;
export const csvDelimiterSchema = z.enum(CSV_DELIMITERS);
export type CsvDelimiter = z.infer<typeof csvDelimiterSchema>;

/** `utf-8` with or without byte order mark (a BOM is dropped), or `windows-1252`. */
export const CSV_ENCODINGS = ['utf-8', 'windows-1252'] as const;
export const csvEncodingSchema = z.enum(CSV_ENCODINGS);
export type CsvEncoding = z.infer<typeof csvEncodingSchema>;

/** `DD.MM.YY`: 00–69 is read as 20xx, 70–99 as 19xx. */
export const CSV_DATE_FORMATS = ['DD.MM.YYYY', 'DD.MM.YY', 'YYYY-MM-DD', 'DD/MM/YYYY'] as const;
export const csvDateFormatSchema = z.enum(CSV_DATE_FORMATS);
export type CsvDateFormat = z.infer<typeof csvDateFormatSchema>;

/** The decimal separator; the other character may group thousands (`1.234,56` / `1,234.56`). */
export const CSV_DECIMAL_SEPARATORS = [',', '.'] as const;
export const csvDecimalSeparatorSchema = z.enum(CSV_DECIMAL_SEPARATORS);
export type CsvDecimalSeparator = z.infer<typeof csvDecimalSeparatorSchema>;

/** Limits of a mapping. */
export const MAX_CSV_COLUMNS = 200;
export const MAX_CSV_HEADER_ROW = 50;
export const MAX_CSV_FOOTER_ROWS = 20;
export const MAX_CSV_REFERENCE_COLUMNS = 10;
export const MAX_CSV_DEBIT_VALUES = 10;

/** A column of the file, counting from 0 in the order of the header line. */
export const csvColumnSchema = z
  .number()
  .int()
  .min(0)
  .max(MAX_CSV_COLUMNS - 1);

/**
 * The amount in exactly one of three forms:
 * - `signed`: one column with a sign, negative = money out;
 * - `debit_credit`: a column for money out ("Soll") and one for money in ("Haben"); exactly one of
 *   them carries an amount per line, its sign is ignored;
 * - `indicator`: one column with the amount (no minus sign) and one with a marker; the values in
 *   `debitValues` and the known debit markers (S, Soll, D, Debit, DR, DBIT, Belastung,
 *   Lastschrift, -) mean money out, the known credit markers (H, Haben, C, Credit, CR, CRDT,
 *   Gutschrift, +) money in – compared without regard to case and white space. Any other marker,
 *   and an empty one, makes the line unreadable (R-BANK-01).
 */
export const csvAmountMappingSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('signed'), column: csvColumnSchema }),
  z.strictObject({
    kind: z.literal('debit_credit'),
    debit: csvColumnSchema,
    credit: csvColumnSchema,
  }),
  z.strictObject({
    kind: z.literal('indicator'),
    column: csvColumnSchema,
    indicator: csvColumnSchema,
    debitValues: z.array(z.string().trim().min(1).max(20)).min(1).max(MAX_CSV_DEBIT_VALUES),
  }),
]);
export type CsvAmountMapping = z.infer<typeof csvAmountMappingSchema>;

export const CSV_AMOUNT_KINDS = ['signed', 'debit_credit', 'indicator'] as const;

/** Which column fills which field of a transaction. */
export const csvColumnsMappingSchema = z.strictObject({
  bookingDate: csvColumnSchema,
  valueDate: csvColumnSchema.nullable(),
  counterpartyName: csvColumnSchema.nullable(),
  counterpartyIban: csvColumnSchema.nullable(),
  /** Joined with a space, in this order; empty cells are left out. May be empty. */
  reference: z.array(csvColumnSchema).max(MAX_CSV_REFERENCE_COLUMNS),
  /** When set, every line must say `EUR`. */
  currency: csvColumnSchema.nullable(),
});

export const bankCsvMappingSchema = z
  .strictObject({
    version: z.literal(1),
    file: z.strictObject({
      delimiter: csvDelimiterSchema,
      encoding: csvEncodingSchema,
      /** Line of the file (counting from 1) that holds the header; everything before is skipped. */
      headerRow: z.number().int().min(1).max(MAX_CSV_HEADER_ROW),
      /** Lines at the end of the file that are not transactions (a sum, a balance). */
      footerRows: z.number().int().min(0).max(MAX_CSV_FOOTER_ROWS),
    }),
    dateFormat: csvDateFormatSchema,
    decimalSeparator: csvDecimalSeparatorSchema,
    columns: csvColumnsMappingSchema,
    amount: csvAmountMappingSchema,
  })
  .superRefine((value, ctx) => {
    // A column fills one field only: two fields from one column are a mistake in the mapping.
    const used: [string, number][] = [
      ['columns.bookingDate', value.columns.bookingDate],
      ...optionalColumn('columns.valueDate', value.columns.valueDate),
      ...optionalColumn('columns.counterpartyName', value.columns.counterpartyName),
      ...optionalColumn('columns.counterpartyIban', value.columns.counterpartyIban),
      ...value.columns.reference.map((column, index): [string, number] => [
        `columns.reference.${String(index)}`,
        column,
      ]),
      ...optionalColumn('columns.currency', value.columns.currency),
      ...amountColumns(value.amount),
    ];
    const seen = new Set<number>();
    for (const [path, column] of used) {
      if (seen.has(column)) {
        ctx.addIssue({
          code: 'custom',
          path: path.split('.'),
          message: 'A column can fill only one field',
        });
      }
      seen.add(column);
    }
  });
export type BankCsvMapping = z.infer<typeof bankCsvMappingSchema>;

function optionalColumn(path: string, column: number | null): [string, number][] {
  return column === null ? [] : [[path, column]];
}

function amountColumns(amount: CsvAmountMapping): [string, number][] {
  switch (amount.kind) {
    case 'signed':
      return [['amount.column', amount.column]];
    case 'debit_credit':
      return [
        ['amount.debit', amount.debit],
        ['amount.credit', amount.credit],
      ];
    case 'indicator':
      return [
        ['amount.column', amount.column],
        ['amount.indicator', amount.indicator],
      ];
  }
}

/** A stored mapping of an account. */
export const bankImportMappingSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  mapping: bankCsvMappingSchema,
  /** The header line of the file it was made from, as written there. */
  header: z.array(z.string()).max(MAX_CSV_COLUMNS),
  validFrom: instantSchema,
  createdByName: z.string().nullable(),
});
export type BankImportMapping = z.infer<typeof bankImportMappingSchema>;

/** `GET /bank/accounts/:id/import-mapping` – the valid mapping, `null` while there is none. */
export const bankImportMappingResponseSchema = z.object({
  mapping: bankImportMappingSchema.nullable(),
});

/**
 * `POST /bank/accounts/:id/import-mapping` – multipart: `file` (the CSV the mapping was made
 * with) and `mapping` (JSON text of `bankCsvMappingSchema`). The whole file is read with the
 * mapping first; nothing is stored unless every line can be read. Answers 201 with the new
 * mapping. Only for a bank account with the profile `custom_csv`.
 */
export const saveImportMappingFieldsSchema = z.object({
  mapping: z
    .string()
    .max(20_000)
    .transform((text, ctx): unknown => {
      try {
        return JSON.parse(text);
      } catch {
        ctx.addIssue({ code: 'custom', message: 'Not JSON' });
        return z.NEVER;
      }
    })
    .pipe(bankCsvMappingSchema),
});

/**
 * `details` of `BANK_IMPORT_ROW_UNREADABLE`: the first line of the file that cannot be read with
 * the mapping – the whole file is refused. The content of the cell is never part of it.
 */
export const importRowUnreadableErrorDetailsSchema = z.object({
  /** Line of the file, counting from 1. */
  line: z.number().int().min(1),
  /** Column counting from 1; `null` when the line as a whole is wrong (`column_count`). */
  column: z.number().int().min(1).nullable(),
  /** The header of that column, shortened; `null` with `column`. */
  columnName: z.string().max(60).nullable(),
  problem: importRowProblemSchema,
});
export type ImportRowUnreadableErrorDetails = z.infer<typeof importRowUnreadableErrorDetailsSchema>;
