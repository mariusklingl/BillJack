import { z } from 'zod';
import {
  csvColumnSchema,
  csvDateFormatSchema,
  csvDecimalSeparatorSchema,
  csvDelimiterSchema,
  csvEncodingSchema,
  MAX_CSV_FOOTER_ROWS,
  MAX_CSV_HEADER_ROW,
} from './bank-import-mapping.ts';
import { centsSchema, dateSchema, idSchema, instantSchema } from './common.ts';
import { numberSequenceTypeSchema } from './kernel/numbering.ts';

// Taking over data from another system (MIG-01 … MIG-05): contacts and
// products from a CSV file with a column mapping chosen on screen, old invoices as unchangeable
// `legacy` documents with their original PDF, and the start values of the number ranges
// (R-NUM-05). A dry run writes nothing; a second run over the same file creates nothing.
// A profile for one particular program is only a mapping table (`profiles/README.md`).
// Routes under `/api/v1/migration`: everything needs `manage` and a session (no API token).

export const IMPORT_KINDS = ['contacts', 'products', 'legacy_invoice', 'number_sequence'] as const;
export const importKindSchema = z.enum(IMPORT_KINDS);
export type ImportKind = z.infer<typeof importKindSchema>;

/** The kinds that come from a CSV file with a mapping. */
export const CSV_IMPORT_KINDS = ['contacts', 'products', 'legacy_invoices'] as const;
export const csvImportKindSchema = z.enum(CSV_IMPORT_KINDS);
export type CsvImportKind = z.infer<typeof csvImportKindSchema>;

/** A file with more data lines is refused; the import is for a freelancer's data. */
export const MAX_MIGRATION_ROWS = 5000;
export const IMPORT_REPORT_LINES = 1000;

// ── the fields to map ───────────────────────────────────────────────────────────────────────

export const CONTACT_IMPORT_FIELDS = [
  'number',
  'organizationName',
  'name',
  'firstName',
  'lastName',
  'street',
  'zip',
  'city',
  'country',
  'email',
  'phone',
  'vatId',
  'notes',
] as const;
export const PRODUCT_IMPORT_FIELDS = [
  'number',
  'name',
  'description',
  'unit',
  'price',
  'kind',
] as const;
export const LEGACY_IMPORT_FIELDS = [
  'number',
  'invoiceDate',
  'serviceDate',
  'dueDate',
  'gross',
  'open',
  'recipientName',
  'customerNumber',
  'subject',
  'pdfName',
] as const;

export const IMPORT_FIELDS = {
  contacts: CONTACT_IMPORT_FIELDS,
  products: PRODUCT_IMPORT_FIELDS,
  legacy_invoices: LEGACY_IMPORT_FIELDS,
} as const satisfies Record<CsvImportKind, readonly string[]>;

/** Fields that may take several columns (a text spread over them, joined by a space). */
export const MULTIPLE_IMPORT_FIELDS = ['street', 'notes', 'description', 'subject'] as const;

/** Fields that must be mapped for the kind (one of `name`, `organizationName`, `lastName` for contacts). */
export const REQUIRED_IMPORT_FIELDS = {
  contacts: [],
  products: ['name', 'price'],
  legacy_invoices: ['number', 'invoiceDate', 'gross', 'open', 'recipientName'],
} as const satisfies Record<CsvImportKind, readonly string[]>;

// ── step 1: read the file ───────────────────────────────────────────────────────────────────

export const importFileLayoutSchema = z.object({
  encoding: csvEncodingSchema,
  delimiter: csvDelimiterSchema,
  /** Line of the header, counting from 1. */
  headerRow: z.number().int().min(1).max(MAX_CSV_HEADER_ROW),
  footerRows: z.number().int().min(0).max(MAX_CSV_FOOTER_ROWS),
});
export type ImportFileLayout = z.infer<typeof importFileLayoutSchema>;

/** A mapping as the screen sends it: layout, formats and per field the columns (from 0). */
export const importMappingSchema = z.strictObject({
  file: importFileLayoutSchema,
  dateFormat: csvDateFormatSchema,
  decimalSeparator: csvDecimalSeparatorSchema,
  fields: z.record(z.string().max(40), z.array(csvColumnSchema).max(10)),
});
export type ImportMapping = z.infer<typeof importMappingSchema>;

/** The mapping travels as JSON text inside the multipart form. */
export const importMappingFieldSchema = z
  .string()
  .max(10_000)
  .transform((text, ctx) => {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      ctx.addIssue({ code: 'custom', message: 'The mapping is not valid JSON' });
      return z.NEVER;
    }
  })
  .pipe(importMappingSchema);

export const analyzeImportFieldsSchema = z.object({ kind: csvImportKindSchema });

export const importAnalysisSchema = z.object({
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  layout: importFileLayoutSchema,
  /** The header cells in file order. */
  header: z.array(z.string()),
  /** The first lines (cells in file order) for the example values. */
  samples: z.array(z.array(z.string())),
  rowCount: z.number().int().min(0),
  /** A proposal; nothing is applied without the user confirming it. */
  suggestion: importMappingSchema,
});
export type ImportAnalysis = z.infer<typeof importAnalysisSchema>;

// ── step 2/3: dry run and import ────────────────────────────────────────────────────────────

export const IMPORT_OUTCOMES = ['create', 'duplicate', 'invalid'] as const;
export const importOutcomeSchema = z.enum(IMPORT_OUTCOMES);
export type ImportOutcome = z.infer<typeof importOutcomeSchema>;

/** Why a line is not created. The report names the line and the reason – never the content. */
export const IMPORT_REASONS = [
  'number_exists',
  'duplicate_in_file',
  'same_name_exists',
  'name_missing',
  'number_invalid',
  'price_invalid',
  'amount_invalid',
  'date_invalid',
  'email_invalid',
  'vat_id_invalid',
  'country_invalid',
  'address_incomplete',
  'open_exceeds_gross',
  'row_unreadable',
] as const;
export const importReasonSchema = z.enum(IMPORT_REASONS);
export type ImportReason = z.infer<typeof importReasonSchema>;

export const importLineSchema = z.object({
  /** The line of the file, counting from 1. */
  line: z.number().int().min(1),
  outcome: importOutcomeSchema,
  reason: importReasonSchema.nullable(),
});
export type ImportLine = z.infer<typeof importLineSchema>;

export const importTotalsSchema = z.object({
  rows: z.number().int().min(0),
  create: z.number().int().min(0),
  duplicate: z.number().int().min(0),
  invalid: z.number().int().min(0),
});

/** One line of a file of old invoices, read and checked – the screen then sends each with its PDF. */
export const legacyInvoiceRowSchema = z.object({
  line: z.number().int().min(1),
  number: z.string(),
  invoiceDate: dateSchema,
  serviceDate: dateSchema.nullable(),
  dueDate: dateSchema.nullable(),
  grossCents: centsSchema,
  openCents: centsSchema,
  recipientName: z.string().nullable(),
  customerNumber: z.string().nullable(),
  subject: z.string().nullable(),
  pdfName: z.string().nullable(),
});
export type LegacyInvoiceRow = z.infer<typeof legacyInvoiceRowSchema>;

export const importReportSchema = z.object({
  kind: csvImportKindSchema,
  /** `true`: nothing was written. */
  dryRun: z.boolean(),
  totals: importTotalsSchema,
  /** The lines (at most `IMPORT_REPORT_LINES`); `truncated` when there were more. */
  lines: z.array(importLineSchema),
  truncated: z.boolean(),
  /** Old invoices: sum of the open amounts of the lines that would be (or were) taken over. */
  openSumCents: centsSchema.nullable(),
  /** Old invoices: the lines to send one by one; empty for the other kinds. */
  legacyRows: z.array(legacyInvoiceRowSchema),
  /** The run that was written; `null` in a dry run. */
  runId: idSchema.nullable(),
});
export type ImportReport = z.infer<typeof importReportSchema>;

/** The dry run (preview): any kind, nothing is written. */
export const importFormFieldsSchema = z.object({
  kind: csvImportKindSchema,
  mapping: importMappingFieldSchema,
});

/** The import itself: contacts and products. Old invoices come one by one with their PDF. */
export const importCommitFieldsSchema = z.object({
  kind: z.enum(['contacts', 'products']),
  mapping: importMappingFieldSchema,
});

// ── old invoices, one by one ────────────────────────────────────────────────────────────────

const invoiceNumberSchema = z.string().trim().min(1).max(40);

/** `POST /migration/legacy-invoices` (multipart: the original PDF and these fields). */
export const legacyInvoiceFieldsSchema = z.object({
  number: invoiceNumberSchema,
  invoiceDate: dateSchema,
  serviceDate: dateSchema.optional(),
  dueDate: dateSchema.optional(),
  grossCents: z.coerce.number().int().min(0).max(99_999_999_99),
  openCents: z.coerce.number().int().min(0).max(99_999_999_99),
  recipientName: z.string().trim().min(1).max(200),
  customerNumber: z.string().trim().min(1).max(40).optional(),
  subject: z.string().trim().min(1).max(200).optional(),
  dryRun: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
});
export type LegacyInvoiceFields = z.infer<typeof legacyInvoiceFieldsSchema>;

export const legacyInvoiceResultSchema = z.object({
  outcome: z.enum(['created', 'duplicate']),
  /** `null` in a dry run. */
  invoiceId: idSchema.nullable(),
  number: z.string(),
});
export type LegacyInvoiceResult = z.infer<typeof legacyInvoiceResultSchema>;

// ── number ranges (R-NUM-05) ────────────────────────────────────────────────────────────────

export const MIGRATION_SEQUENCE_TYPES = ['invoice', 'correction', 'contact', 'product'] as const;
export type MigrationSequenceType = (typeof MIGRATION_SEQUENCE_TYPES)[number];

export const setStartNumberRequestSchema = z.strictObject({
  type: numberSequenceTypeSchema.extract(MIGRATION_SEQUENCE_TYPES),
  nextValue: z.number().int().min(1).max(999_999_999),
});
export type SetStartNumberRequest = z.infer<typeof setStartNumberRequestSchema>;

export const startNumberStateSchema = z.object({
  type: numberSequenceTypeSchema,
  format: z.string(),
  nextValue: z.number().int(),
  /** Still at its default: no number was handed out, so the start value may be set. */
  settable: z.boolean(),
});
export type StartNumberState = z.infer<typeof startNumberStateSchema>;

// ── the reconciliation report ───────────────────────────────────────────────────────────────

export const importRunSchema = z.object({
  id: idSchema,
  kind: importKindSchema,
  rowsTotal: z.number().int().min(0),
  createdCount: z.number().int().min(0),
  duplicateCount: z.number().int().min(0),
  invalidCount: z.number().int().min(0),
  /** Old invoices: the gross sum of what was taken over. */
  sumCents: centsSchema.nullable(),
  fileId: idSchema.nullable(),
  createdAt: instantSchema,
});
export type ImportRun = z.infer<typeof importRunSchema>;

export const migrationSummarySchema = z.object({
  legacy: z.object({
    count: z.number().int().min(0),
    grossCents: centsSchema,
    openCents: centsSchema,
  }),
  sequences: z.array(startNumberStateSchema),
  runs: z.array(importRunSchema),
});
export type MigrationSummary = z.infer<typeof migrationSummarySchema>;

export const MIGRATION_ERROR_CODES = [
  /** 409 – a number was handed out already (or the range was raised): the start value stays (R-NUM-05); `details.type`. */
  'MIGRATION_SEQUENCE_IN_USE',
  /** 422 – the file cannot be read; `details.reason`. */
  'MIGRATION_FILE_UNREADABLE',
  /** 422 – the mapping lacks fields or points outside the header; `details.fields`. */
  'MIGRATION_MAPPING_INVALID',
] as const;
export type MigrationErrorCode = (typeof MIGRATION_ERROR_CODES)[number];

export const MIGRATION_FILE_PROBLEMS = [
  'empty',
  'header_missing',
  'too_many_rows',
  'encoding',
  'not_pdf',
] as const;
export const migrationFileUnreadableDetailsSchema = z.object({
  reason: z.enum(MIGRATION_FILE_PROBLEMS),
});
export const migrationMappingInvalidDetailsSchema = z.object({
  fields: z.array(z.string()),
});
export const migrationSequenceInUseDetailsSchema = z.object({
  type: numberSequenceTypeSchema,
});
