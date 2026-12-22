import { z } from 'zod';
import { EUER_LINE_KINDS, EUER_SECTIONS, euerPositionKeySchema } from './categories.ts';
import { centsSchema, dateSchema, idSchema, instantSchema } from './common.ts';
import { fileRefSchema } from './kernel/files.ts';
import { quarterSchema } from './receipts.ts';
import { incomeTypeSchema } from './settings/tax-status.ts';

// Reports (RPT-01 … RPT-07, RPT-11 … RPT-13): the EÜR with its origin down to every allocation,
// the ELSTER help, the year-end check and closing a year. The EÜR is computed from the
// allocations on every request and stored only once – as the immutable snapshot of a closed year
// (R-EUR-07). Nothing here gives tax advice: the lines are those of the official form, and every
// number can be traced back to its bookings (R-GOBD-02).

// ── period ─────────────────────────────────────────────────────────────────────────────────

export const REPORT_PERIOD_KINDS = ['year', 'quarter', 'month'] as const;
export const reportPeriodKindSchema = z.enum(REPORT_PERIOD_KINDS);

const yearField = z.coerce.number().int().min(2020).max(2100);

/** `?year=2026` · `&quarter=1…4` · or `&month=1…12` (not both). */
export const euerQuerySchema = z
  .object({
    year: yearField,
    quarter: z.coerce.number().int().min(1).max(4).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
  })
  .refine((value) => value.quarter === undefined || value.month === undefined, {
    path: ['month'],
    message: 'Either a quarter or a month',
  });
export type EuerQuery = z.infer<typeof euerQuerySchema>;

export const reportPeriodSchema = z.object({
  kind: reportPeriodKindSchema,
  from: dateSchema,
  to: dateSchema,
});
export type ReportPeriod = z.infer<typeof reportPeriodSchema>;

// ── lines ──────────────────────────────────────────────────────────────────────────────────

/**
 * Where the money of a booking comes from: payments of `invoice`s, refunds paid back on a
 * `correction`, payments of `receipt`s (split on their items), `direct` bookings on a category,
 * and `non_cash` bookings without money flow (depreciation of fixed assets, R-AFA-02).
 */
export const EUER_ORIGINS = ['invoice', 'correction', 'receipt', 'direct', 'non_cash'] as const;
export const euerOriginSchema = z.enum(EUER_ORIGINS);
export type EuerOrigin = z.infer<typeof euerOriginSchema>;

/** A line's amount by category (invoices and corrections have none). */
export const euerShareSchema = z.object({
  origin: euerOriginSchema,
  categoryId: idSchema.nullable(),
  /** The category's name now; `null` for invoices and corrections. */
  categoryName: z.string().nullable(),
  valueCents: centsSchema,
  nonDeductibleCents: centsSchema,
  bookingCount: z.number().int().min(0),
});
export type EuerShare = z.infer<typeof euerShareSchema>;

export const euerLineResultSchema = z.object({
  lineNo: z.number().int().min(1),
  kennzahl: z.string().nullable(),
  label: z.string(),
  section: z.enum(EUER_SECTIONS),
  kind: z.enum(EUER_LINE_KINDS),
  positionKey: euerPositionKeySchema.nullable(),
  /**
   * Income and expense lines positive as the form wants them (a refund lowers its line);
   * sums by the formula of the schema; Entnahmen/Einlagen positive.
   */
  valueCents: centsSchema,
  /**
   * Lines with a column "nicht abziehbar" (gifts 62, hospitality 63, R-EUR-10): that part. It is
   * shown with its own code and is not part of the sums.
   */
  nonDeductibleCents: centsSchema,
  nonDeductibleKennzahl: z.string().nullable(),
  bookingCount: z.number().int().min(0),
  shares: z.array(euerShareSchema),
});
export type EuerLineResult = z.infer<typeof euerLineResultSchema>;

/** Bookings whose category has no line in the schema of the year: they block closing. */
export const euerUnassignedSchema = z.object({
  /** Signed money flow (+ in, − out). */
  amountCents: centsSchema,
  bookingCount: z.number().int().min(0),
  shares: z.array(euerShareSchema),
});

export const euerTotalsSchema = z.object({
  /** Line 23 (Summe Betriebseinnahmen). */
  incomeCents: centsSchema,
  /** Line 75 (Summe Betriebsausgaben). */
  expenseCents: centsSchema,
  /** Line 97 (Gewinn/Verlust), negative for a loss. */
  profitCents: centsSchema,
  /** Line 106. */
  withdrawalsCents: centsSchema,
  /** Line 107. */
  depositsCents: centsSchema,
});
export type EuerTotals = z.infer<typeof euerTotalsSchema>;

/**
 * Where every cent of the period went – the proof that nothing is counted twice or not at all:
 * `cashFlowCents` + `nonCashIncomeCents` − `nonCashExpenseCents` = `incomeCents` − `expenseCents`
 * − `withdrawalFlowCents` + `depositFlowCents` + `neutralCents` + `privateUseCents`
 * + `unassignedCents`. What ran over "Privat bezahlt" is an Einlage on top (R-BEL-07).
 */
export const euerReconciliationSchema = z.object({
  /** Σ of all money flows of the period (business and private part of every allocation). */
  cashFlowCents: centsSchema,
  /** Income lines (`value`, not the "thereof" lines). */
  incomeCents: centsSchema,
  /** Expense lines including their non-deductible parts. */
  expenseCents: centsSchema,
  /** Entnahmen out of the money flows: private shares (R-EUR-09) and direct withdrawals. */
  withdrawalFlowCents: centsSchema,
  /** Einlagen out of the money flows: direct deposits. */
  depositFlowCents: centsSchema,
  /** Transfers between own accounts (R-EUR-05). */
  neutralCents: centsSchema,
  /** Private shares paid with private money ("Privat bezahlt"): neither business nor Entnahme. */
  privateUseCents: centsSchema,
  unassignedCents: centsSchema,
  /** Without money flow (4.2b, R-AFA-02): not part of `cashFlowCents`. */
  nonCashExpenseCents: centsSchema,
  nonCashIncomeCents: centsSchema,
});
export type EuerReconciliation = z.infer<typeof euerReconciliationSchema>;

/** One value to type into ELSTER, in the order of the form; only values ≠ 0 (RPT-05). */
export const elsterRowSchema = z.object({
  section: z.enum(['income', 'expense', 'private']),
  lineNo: z.number().int(),
  kennzahl: z.string().nullable(),
  label: z.string(),
  valueCents: centsSchema,
});
export type ElsterRow = z.infer<typeof elsterRowSchema>;

export const euerSchemaInfoSchema = z.object({
  /** The year of the schema used – another one than the report's when `fallback`. */
  taxYear: z.number().int(),
  /** `false`: compare the line numbers with the official form before filing. */
  verified: z.boolean(),
  fallback: z.boolean(),
  source: z.string(),
});

/** `GET /reports/euer` – the EÜR of a year, quarter or month. */
export const euerReportSchema = z.object({
  taxYear: z.number().int(),
  period: reportPeriodSchema,
  schema: euerSchemaInfoSchema,
  /** `snapshot`: the stored state of a closed year (R-EUR-07); `live`: computed now. */
  source: z.enum(['live', 'snapshot']),
  /** Every line of the form in its order; lines without a value carry 0. */
  lines: z.array(euerLineResultSchema),
  unassigned: euerUnassignedSchema,
  totals: euerTotalsSchema,
  reconciliation: euerReconciliationSchema,
  elster: z.array(elsterRowSchema),
  /**
   * R-KU-06: received payments of invoices taxable in Germany – the basis of the small-business
   * limits, not the income of the EÜR.
   */
  totalTurnoverCents: centsSchema,
  /** Bank lines of the period with something left to allocate (R-EUR-05) – a warning. */
  unallocatedTransactions: z.number().int().min(0),
  /**
   * R-EUR-05: money in of the period that somebody set to "ignored" – it is no income in this
   * report, so it stays visible as a warning. Missing in a year closed before the field existed.
   */
  ignoredIncome: z.object({ count: z.number().int().min(0), sumCents: centsSchema }).optional(),
  /** The kind of income at the end of the period – a header value of the form (ELSTER help). */
  incomeType: incomeTypeSchema.nullable(),
  lock: z.object({ lockedAt: instantSchema }).nullable(),
});
export type EuerReport = z.infer<typeof euerReportSchema>;

// ── drill-down (RPT-02) ────────────────────────────────────────────────────────────────────

/** `GET /reports/euer/entries` – the bookings of one line (`lineNo`) or of `unassigned`. */
export const euerEntriesQuerySchema = z
  .object({
    year: yearField,
    quarter: z.coerce.number().int().min(1).max(4).optional(),
    month: z.coerce.number().int().min(1).max(12).optional(),
    lineNo: z.coerce.number().int().min(1).max(999).optional(),
    bucket: z.literal('unassigned').optional(),
  })
  .refine((value) => value.quarter === undefined || value.month === undefined, {
    path: ['month'],
    message: 'Either a quarter or a month',
  })
  .refine((value) => (value.lineNo === undefined) !== (value.bucket === undefined), {
    path: ['lineNo'],
    message: 'Either a line or the bucket "unassigned"',
  });
export type EuerEntriesQuery = z.infer<typeof euerEntriesQuerySchema>;

/** What one booking adds to one line. */
export const euerEntrySchema = z.object({
  /** Stable within a report: the allocation, and the receipt item for split receipts. */
  bookingId: z.string().min(1).max(100),
  /** `null` = unassigned. */
  lineNo: z.number().int().nullable(),
  allocationId: idSchema.nullable(),
  transactionId: idSchema.nullable(),
  recognizedOn: dateSchema,
  /** Moved to the other year by the ten-day rule (R-EUR-06). */
  tenDayRule: z.boolean(),
  origin: euerOriginSchema,
  categoryId: idSchema.nullable(),
  /** The line's value from this booking (signed money flow for `unassigned`). */
  valueCents: centsSchema,
  nonDeductibleCents: centsSchema,
});
export type EuerEntry = z.infer<typeof euerEntrySchema>;

/** An entry as the drill-down shows it: with document, counterparty and category name. */
export const euerEntryViewSchema = euerEntrySchema.extend({
  categoryName: z.string().nullable(),
  document: z
    .object({
      type: z.enum(['invoice', 'receipt']),
      id: idSchema,
      number: z.string().nullable(),
    })
    .nullable(),
  counterpartyName: z.string().nullable(),
});
export type EuerEntryView = z.infer<typeof euerEntryViewSchema>;

export const euerEntriesResponseSchema = z.object({
  lineNo: z.number().int().nullable(),
  /** = Σ `items.valueCents`. */
  valueCents: centsSchema,
  nonDeductibleCents: centsSchema,
  items: z.array(euerEntryViewSchema),
});
export type EuerEntriesResponse = z.infer<typeof euerEntriesResponseSchema>;

/** `GET /reports/euer/csv` and `/reports/euer/pdf` take the same query as the report. */
export const euerExportQuerySchema = euerQuerySchema;

// ── § 13b (R-KU-09) ────────────────────────────────────────────────────────────────────────

export const reverseChargeQuerySchema = z.object({ year: yearField });

export const reverseChargeQuarterSchema = z.object({
  period: quarterSchema,
  baseCents: centsSchema,
  taxCents: centsSchema,
  receiptCount: z.number().int().min(0),
  /**
   * Cancelled receipts of the quarter, not part of the sums above (R-KU-09): if the quarter was
   * declared before the cancellation, the declaration may need a correction.
   */
  cancelledCount: z.number().int().min(0),
  cancelledTaxCents: centsSchema,
  /** 10th after the quarter, moved to the next working day (R-FRIST-01). */
  deadline: dateSchema,
});

/** `GET /reports/reverse-charge?year=` – the tax owed for services bought abroad, per quarter. */
export const reverseChargeOverviewSchema = z.object({
  taxYear: z.number().int(),
  quarters: z.array(reverseChargeQuarterSchema),
  baseCents: centsSchema,
  taxCents: centsSchema,
});
export type ReverseChargeOverview = z.infer<typeof reverseChargeOverviewSchema>;

// ── year-end check and closing (RPT-06, RPT-07) ────────────────────────────────────────────

export const YEAR_END_CHECK_CODES = [
  /** The year has not ended yet. */
  'year_not_over',
  /**
   * R-EUR-06/R-EUR-07: the window of the ten-day rule (22.12. – 10.01.) is not over yet; the year
   * closes from 11.01. of the next year on – a recurring payment of the window may still belong
   * to it.
   */
  'ten_day_window_open',
  /** R-EUR-02: the schema of the year is missing or not compared with the official form. */
  'schema_unverified',
  /** Bank lines of the year with something left to allocate (R-EUR-05). */
  'unallocated_transactions',
  /** Invoice or receipt drafts dated in the year. */
  'drafts',
  /** Finalized receipts of the year, to be paid by bank, without (full) payment. */
  'unpaid_bank_receipts',
  /** Bookings whose category has no line in the schema of the year. */
  'unassigned_categories',
  /** The consistency check of the allocations found a deviation. */
  'inconsistencies',
  /** R-EUR-06: payments around the turn of the year – applied or to be looked at. */
  'year_change_payments',
  /** Gifts without a recipient cannot be checked against the 50-euro limit (R-EUR-10). */
  'gifts_without_recipient',
  /** R-AFA-02: depreciation of the year is not booked yet (sources without money flow, 4.2b). */
  'depreciation_pending',
  /** R-BANK-07: bank statements have gaps in the year (hint only). */
  'bank_coverage',
  /**
   * R-AFA-02: refunds of the year on the receipt of a capitalized asset (hint only). BillJack
   * does not lower the acquisition cost; the refund counts like any other refund (R-EUR-11).
   */
  'asset_refunds',
] as const;
export const yearEndCheckCodeSchema = z.enum(YEAR_END_CHECK_CODES);
export type YearEndCheckCode = z.infer<typeof yearEndCheckCodeSchema>;

export const yearEndCheckItemSchema = z.object({
  code: yearEndCheckCodeSchema,
  /** A blocker prevents closing; a hint does not. */
  severity: z.enum(['blocker', 'hint']),
  done: z.boolean(),
  /** How many records are affected (0 when done). */
  count: z.number().int().min(0),
  /** For `year_change_payments`: payments the rule moved automatically. */
  appliedCount: z.number().int().min(0),
});
export type YearEndCheckItem = z.infer<typeof yearEndCheckItemSchema>;

export const filingDeadlineSchema = z.object({
  /** The day the Anlage EÜR is due without an adviser (R-FRIST-01). */
  date: dateSchema,
  /** `true`: 31 July is a Saturday, Sunday or public holiday and the day moved. */
  moved: z.boolean(),
});

export const yearEndPathSchema = z.object({ year: yearField });

/** `GET /reports/year-end/:year` – the check list of a year. */
export const yearEndCheckSchema = z.object({
  taxYear: z.number().int(),
  closable: z.boolean(),
  items: z.array(yearEndCheckItemSchema),
  totals: euerTotalsSchema,
  deadline: filingDeadlineSchema,
  lock: z.object({ lockedAt: instantSchema }).nullable(),
  snapshot: z.object({ id: idSchema, generatedAt: instantSchema }).nullable(),
});
export type YearEndCheck = z.infer<typeof yearEndCheckSchema>;

/** `POST /reports/year-end/:year/close` (`manage`) – the year typed in again as confirmation. */
export const closeYearRequestSchema = z.object({ confirmYear: z.number().int() });
export type CloseYearRequest = z.infer<typeof closeYearRequestSchema>;

/** The stored state of a closed year (R-EUR-07). */
export const euerSnapshotSchema = z.object({
  id: idSchema,
  taxYear: z.number().int(),
  generatedAt: instantSchema,
  /** SHA-256 of the stored values (canonical JSON). */
  payloadSha256: z.string().regex(/^[0-9a-f]{64}$/),
  pdf: fileRefSchema,
  totals: euerTotalsSchema,
});
export type EuerSnapshot = z.infer<typeof euerSnapshotSchema>;

export const euerSnapshotListResponseSchema = z.object({ items: z.array(euerSnapshotSchema) });

/** What a snapshot stores: the report of the year and every entry of its lines. */
export const euerSnapshotPayloadSchema = z.object({
  version: z.literal(1),
  report: euerReportSchema,
  entries: z.array(euerEntrySchema),
});
export type EuerSnapshotPayload = z.infer<typeof euerSnapshotPayloadSchema>;

// ── errors ─────────────────────────────────────────────────────────────────────────────────

export const REPORT_ERROR_CODES = [
  /** 409 – the check has blockers; `details.blockers` lists their codes. */
  'REPORT_YEAR_NOT_CLOSABLE',
  /** 409 – the year is already closed; `details.taxYear`. */
  'REPORT_YEAR_ALREADY_CLOSED',
  /** 502 – the PDF of the EÜR could not be rendered; nothing was locked or stored. No details. */
  'REPORT_PDF_FAILED',
] as const;
export type ReportErrorCode = (typeof REPORT_ERROR_CODES)[number];

export const reportYearNotClosableDetailsSchema = z.object({
  blockers: z.array(yearEndCheckCodeSchema).min(1),
});
export const reportYearAlreadyClosedDetailsSchema = z.object({ taxYear: z.number().int() });
