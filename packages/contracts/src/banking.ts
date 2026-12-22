import { z } from 'zod';
import {
  centsSchema,
  dateSchema,
  ibanSchema,
  idSchema,
  instantSchema,
  pageOf,
  pageQuerySchema,
  textSchema,
} from './common.ts';
import { fileRefSchema } from './kernel/files.ts';

// Payment accounts, bank import and transactions (BNK-01 … BNK-07; screens SCR-40, SCR-41,
// SCR-44, SCR-45; rules R-BANK-01 … R-BANK-06). Routes under `/api/v1/bank`; reading needs
// `read`, everything else `write`.
//
// A transaction is a fact from outside: once stored, only its allocation state, its open amount
// and its note ever change (R-BANK-05); the database enforces it. A mistake in a manual entry is
// corrected by a second entry, not by an edit.

// ───────────────────────────── payment accounts ─────────────────────────────

/** `bank`: filled by CSV import. `cash`: kept by hand, never negative. `private`: paid privately. */
export const PAYMENT_ACCOUNT_KINDS = ['bank', 'cash', 'private'] as const;
export const paymentAccountKindSchema = z.enum(PAYMENT_ACCOUNT_KINDS);
export type PaymentAccountKind = z.infer<typeof paymentAccountKindSchema>;

/**
 * How a bank's export is read (R-BANK-01, BNK-08): `n26_csv` the CSV of one bank, `camt053` the
 * ISO 20022 statement (XML, versions .02/.04/.08) that German banks offer for download,
 * `custom_csv` a CSV of any bank with a column mapping kept at the account (
 * `bank-import-mapping.ts`).
 */
export const IMPORT_PROFILES = ['n26_csv', 'camt053', 'custom_csv'] as const;
export const importProfileSchema = z.enum(IMPORT_PROFILES);
export type ImportProfile = z.infer<typeof importProfileSchema>;

/** The profiles an account can be set to today. */
export const SELECTABLE_IMPORT_PROFILES = ['n26_csv', 'camt053', 'custom_csv'] as const;
export const selectableImportProfileSchema = z.enum(SELECTABLE_IMPORT_PROFILES);

/** What a file turned out to be by its content (`BANK_IMPORT_FORMAT_MISMATCH`). */
export const IMPORT_FILE_FORMATS = ['csv', 'camt053'] as const;

/** The two accounts every workspace has from the start: „Barkasse“ and „Privat bezahlt“. */
export const SYSTEM_PAYMENT_ACCOUNTS = ['cash', 'private'] as const;

export const paymentAccountSchema = z.object({
  id: idSchema,
  name: z.string(),
  kind: paymentAccountKindSchema,
  /** `cash` / `private` for the two built-in accounts, which cannot be archived. */
  systemKey: z.enum(SYSTEM_PAYMENT_ACCOUNTS).nullable(),
  currency: z.literal('EUR'),
  /** The workspace's own account; `null` for cash and private. */
  iban: z.string().nullable(),
  importProfile: importProfileSchema.nullable(),
  openingBalanceCents: centsSchema,
  /** The day before the first transaction; `null` for an account that starts at 0. */
  openingDate: dateSchema.nullable(),
  /** "Saldo laut Bank" (R-BANK-06): what the bank says, for comparison only. */
  bankBalanceCents: centsSchema.nullable(),
  bankBalanceDate: dateSchema.nullable(),
  archivedAt: instantSchema.nullable(),

  /** Derived: opening balance + all transactions (R-BANK-06). */
  balanceCents: centsSchema,
  /**
   * Derived: `bankBalanceCents` − (opening balance + transactions up to `bankBalanceDate`);
   * `null` without a bank balance. Anything but 0 is shown as a warning.
   */
  bankBalanceDifferenceCents: centsSchema.nullable(),
  transactionCount: z.number().int().min(0),
  /** Transactions in state `open` or `partial`. */
  openCount: z.number().int().min(0),
  lastImportAt: instantSchema.nullable(),
  createdAt: instantSchema,
  updatedAt: instantSchema,
});
export type PaymentAccount = z.infer<typeof paymentAccountSchema>;

/** `GET /bank/accounts` – the built-in accounts exist from the first call on. */
export const paymentAccountListQuerySchema = z.object({
  archived: z.enum(['exclude', 'include']).default('exclude'),
});
export const paymentAccountListResponseSchema = z.object({
  accounts: z.array(paymentAccountSchema),
  /** Sum of the balances of the accounts listed. */
  totalBalanceCents: centsSchema,
});

const accountBalanceFields = {
  openingBalanceCents: centsSchema.min(-99_999_999_99).max(99_999_999_99),
  openingDate: dateSchema.nullable(),
  bankBalanceCents: centsSchema.min(-99_999_999_99).max(99_999_999_99).nullable(),
  bankBalanceDate: dateSchema.nullable(),
};

/** `POST /bank/accounts` – a bank account needs IBAN and import profile, a cash box neither. */
export const createPaymentAccountRequestSchema = z
  .object({
    name: textSchema(80),
    kind: z.enum(['bank', 'cash']),
    iban: ibanSchema.nullable(),
    importProfile: selectableImportProfileSchema.nullable(),
    ...accountBalanceFields,
  })
  .superRefine((value, ctx) => {
    const isBank = value.kind === 'bank';
    if (isBank && value.iban === null) {
      ctx.addIssue({ code: 'custom', path: ['iban'], message: 'A bank account needs an IBAN' });
    }
    if (isBank && value.importProfile === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['importProfile'],
        message: 'Choose an import profile',
      });
    }
    if (!isBank && (value.iban !== null || value.importProfile !== null)) {
      ctx.addIssue({ code: 'custom', path: ['kind'], message: 'A cash box has no IBAN' });
    }
    if ((value.bankBalanceCents === null) !== (value.bankBalanceDate === null)) {
      ctx.addIssue({
        code: 'custom',
        path: ['bankBalanceDate'],
        message: 'Bank balance and its date belong together',
      });
    }
  });
export type CreatePaymentAccountRequest = z.infer<typeof createPaymentAccountRequestSchema>;

/**
 * `PATCH /bank/accounts/:id`. The kind never changes; the IBAN only while the account has no
 * transactions (`BANK_ACCOUNT_IBAN_LOCKED`).
 */
export const updatePaymentAccountRequestSchema = z
  .object({
    name: textSchema(80),
    iban: ibanSchema.nullable(),
    importProfile: selectableImportProfileSchema.nullable(),
    ...accountBalanceFields,
  })
  .partial();
export type UpdatePaymentAccountRequest = z.infer<typeof updatePaymentAccountRequestSchema>;

// ───────────────────────────── transactions ─────────────────────────────

/** `ignored`: deliberately left out (a transfer between own accounts) – nothing allocated. */
export const TRANSACTION_STATES = ['open', 'partial', 'allocated', 'ignored'] as const;
export const transactionStateSchema = z.enum(TRANSACTION_STATES);
export type TransactionState = z.infer<typeof transactionStateSchema>;

/**
 * Why a bank line is left out of the allocation (R-EUR-05): a transfer between own accounts, a
 * line the bank delivered twice, a private movement that does not belong to the business, or
 * something else (with a text). `legacy`: ignored before a reason was asked – never chosen.
 */
export const TRANSACTION_IGNORE_REASONS = [
  'own_transfer',
  'bank_duplicate',
  'private',
  'other',
  'legacy',
] as const;
export const transactionIgnoreReasonSchema = z.enum(TRANSACTION_IGNORE_REASONS);
export type TransactionIgnoreReason = z.infer<typeof transactionIgnoreReasonSchema>;

/** What kind of movement it is (BNK-07), normalized from the bank's own wording. */
export const TRANSACTION_TYPES = [
  'transfer',
  'direct_debit',
  'card',
  'card_refund',
  'reward',
  'fee',
  'cash',
  'other',
] as const;
export const transactionTypeSchema = z.enum(TRANSACTION_TYPES);
export type TransactionType = z.infer<typeof transactionTypeSchema>;

/** The amount in the currency the card was charged in (BNK-07); booked is always the EUR amount. */
export const originalAmountSchema = z.object({
  /** Minor units of `currency`, positive. */
  amountCents: centsSchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  /** As the bank wrote it, a decimal string (`1.0843270000`); `null` if not given. */
  exchangeRate: z
    .string()
    .regex(/^\d{1,6}(\.\d{1,12})?$/)
    .nullable(),
});
export type OriginalAmount = z.infer<typeof originalAmountSchema>;

export const transactionSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  /** `null`: entered by hand. */
  importId: idSchema.nullable(),
  bookingDate: dateSchema,
  valueDate: dateSchema.nullable(),
  counterpartyName: z.string().nullable(),
  counterpartyIban: z.string().nullable(),
  type: transactionTypeSchema,
  reference: z.string().nullable(),
  /** Signed: negative = money out. Never 0. */
  amountCents: centsSchema,
  original: originalAmountSchema.nullable(),
  /** What is not allocated yet, as a positive amount: 0 … |amountCents|. */
  openCents: centsSchema,
  state: transactionStateSchema,
  /**
   * R-EUR-05: why it is ignored – set exactly while `state = 'ignored'`. Optional in the shape so
   * that readers written before the reason existed keep working.
   */
  ignoreReason: transactionIgnoreReasonSchema.nullable().optional(),
  /** The text of the reason `other`. */
  ignoreNote: z.string().nullable().optional(),
  /** R-GOBD-08: why a cash entry was made late; `null` for everything entered in time. */
  lateReason: z.string().nullable().optional(),
  note: z.string().nullable(),
  createdAt: instantSchema,
});
export type Transaction = z.infer<typeof transactionSchema>;

/** `GET /bank/transactions/:id` – with the line as the bank delivered it (R-BANK-05). */
export const transactionDetailSchema = transactionSchema.extend({
  /** Column name → value of the imported line; `null` for a manual entry. */
  raw: z.record(z.string(), z.string()).nullable(),
  import: z.object({ id: idSchema, fileName: z.string(), importedAt: instantSchema }).nullable(),
});
export type TransactionDetail = z.infer<typeof transactionDetailSchema>;

export const TRANSACTION_LIST_TABS = ['all', 'open', 'allocated', 'ignored'] as const;
export const TRANSACTION_SORTS = ['-date', 'date', '-amount', 'amount'] as const;

const transactionFilterShape = {
  /** Leave out for all accounts. */
  accountId: idSchema.optional(),
  /** `open` includes `partial`. */
  tab: z.enum(TRANSACTION_LIST_TABS).default('all'),
  /** Every word must occur in counterparty or reference. */
  q: z.string().trim().max(200).optional(),
  /** Booking date from … to, both inclusive. */
  from: dateSchema.optional(),
  to: dateSchema.optional(),
  direction: z.enum(['in', 'out']).optional(),
  importId: idSchema.optional(),
};

/** `GET /bank/transactions` – newest first. */
export const transactionListQuerySchema = pageQuerySchema.extend({
  ...transactionFilterShape,
  sort: z.enum(TRANSACTION_SORTS).default('-date'),
});
export type TransactionListQuery = z.infer<typeof transactionListQuerySchema>;
export const transactionListResponseSchema = pageOf(transactionSchema);

/** `GET /bank/transactions/summary` – the line under the list. */
export const transactionSummaryQuerySchema = z.object(transactionFilterShape);
export const transactionSummaryResponseSchema = z.object({
  count: z.number().int().min(0),
  openCount: z.number().int().min(0),
  /** Signed sum of the amounts in the filter. */
  sumCents: centsSchema,
  inCents: centsSchema,
  outCents: centsSchema,
});
export type TransactionSummary = z.infer<typeof transactionSummaryResponseSchema>;

/**
 * `POST /bank/transactions` – a movement entered by hand (BNK-06). The amount is positive, the
 * direction gives the sign. Not possible on an archived account; a cash box never goes below 0
 * (`BANK_CASH_BALANCE_NEGATIVE`). An entry in a cash box dated more than `CASH_LATE_AFTER_DAYS`
 * days back needs `lateReason` (R-GOBD-08, `BANK_CASH_LATE_REASON_REQUIRED`); the reason is kept
 * with the movement and never changes. On any other entry `lateReason` is ignored.
 */
export const CASH_LATE_AFTER_DAYS = 10;

export const createManualTransactionRequestSchema = z.object({
  accountId: idSchema,
  bookingDate: dateSchema,
  direction: z.enum(['in', 'out']),
  amountCents: centsSchema.min(1).max(99_999_999_99),
  counterpartyName: textSchema(160).nullable(),
  reference: textSchema(500).nullable(),
  lateReason: textSchema(500).nullable().default(null),
});
export type CreateManualTransactionRequest = z.infer<typeof createManualTransactionRequestSchema>;
/** The same before validation: `lateReason` may be left out. */
export type CreateManualTransactionInput = z.input<typeof createManualTransactionRequestSchema>;

/** `PATCH /bank/transactions/:id` – the note is the one free field of a transaction. */
export const updateTransactionNoteRequestSchema = z.object({
  note: textSchema(1000).nullable(),
});

/** The reasons a person can choose. */
export const SELECTABLE_IGNORE_REASONS = [
  'own_transfer',
  'bank_duplicate',
  'private',
  'other',
] as const;

/**
 * `POST /bank/transactions/:id/ignore` – leaves a line out of the allocation, with a reason
 * (R-EUR-05); `other` needs the text. Ignoring needs a transaction nothing is allocated to
 * (`BANK_TRANSACTION_ALLOCATED`). An ignored line with money in stays visible as a warning of the
 * EÜR and the work list. `/unignore` takes no body.
 */
export const ignoreTransactionRequestSchema = z
  .object({
    reason: z.enum(SELECTABLE_IGNORE_REASONS),
    note: textSchema(500).nullable().default(null),
  })
  .superRefine((value, ctx) => {
    if (value.reason === 'other' && value.note === null) {
      ctx.addIssue({ code: 'custom', path: ['note'], message: 'Required for the reason "other"' });
    }
  });
export type IgnoreTransactionRequest = z.infer<typeof ignoreTransactionRequestSchema>;

// ───────────────────────────── import ─────────────────────────────

/** Why a line of the file cannot be read (R-BANK-04). The line is skipped, the rest imports. */
export const IMPORT_ROW_PROBLEMS = [
  'column_count',
  'booking_date_invalid',
  'value_date_invalid',
  'amount_invalid',
  'amount_zero',
  'original_amount_invalid',
  'currency_invalid',
  'exchange_rate_invalid',
  /** CAMT: `CdtDbtInd` is neither `CRDT` nor `DBIT`. */
  'credit_debit_invalid',
] as const;
export const importRowProblemSchema = z.enum(IMPORT_ROW_PROBLEMS);
export type ImportRowProblem = z.infer<typeof importRowProblemSchema>;

export const importPreviewRowSchema = z.object({
  /**
   * CSV: line in the file, the header being line 1. CAMT: number of the entry (`Ntry`) in the
   * file, counting from 1. Unique within one file.
   */
  line: z.number().int().min(1),
  bookingDate: dateSchema,
  counterpartyName: z.string().nullable(),
  reference: z.string().nullable(),
  type: transactionTypeSchema,
  amountCents: centsSchema,
  original: originalAmountSchema.nullable(),
});

export const importInvalidRowSchema = z.object({
  /** As `importPreviewRowSchema.line`. */
  line: z.number().int().min(1),
  problem: importRowProblemSchema,
  /** The offending value, shortened. */
  value: z.string().max(120).nullable(),
  /** The line as text, shortened – shown as text, never interpreted. */
  raw: z.string().max(500),
});

const importCountsShape = {
  rowsTotal: z.number().int().min(0),
  rowsNew: z.number().int().min(0),
  rowsDuplicate: z.number().int().min(0),
  rowsInvalid: z.number().int().min(0),
  /**
   * Booking dates of all readable lines; `null` when none is readable. CAMT: the period the
   * statement states (`FrToDt`), if it states one.
   */
  period: z.object({ from: dateSchema, to: dateSchema }).nullable(),
  /** Of the new lines only. */
  inCents: centsSchema,
  outCents: centsSchema,
  balanceBeforeCents: centsSchema,
  balanceAfterCents: centsSchema,
};

/**
 * `POST /bank/imports/preview` – multipart: `file` (CSV, at most 5 MB) and `accountId`.
 * Reads and counts, writes nothing (R-BANK-04). A file whose header does not match the profile
 * is refused as a whole (R-BANK-01, `BANK_IMPORT_HEADER_MISMATCH`).
 */
export const importPreviewResponseSchema = z.object({
  /** SHA-256 of the file; sent back with the confirmation. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  fileName: z.string(),
  profile: importProfileSchema,
  ...importCountsShape,
  /** The new lines, newest first – at most 500; `rowsNew` counts all of them. */
  newRows: z.array(importPreviewRowSchema).max(500),
  /** At most 50; `rowsInvalid` counts all of them. */
  invalidRows: z.array(importInvalidRowSchema).max(50),
  /** New lines dated before the newest transaction already there: a gap is being filled. */
  backfill: z
    .object({ count: z.number().int().min(1), from: dateSchema, to: dateSchema })
    .nullable(),
  /** The very same file was imported before. */
  importedBefore: z.object({ importId: idSchema, importedAt: instantSchema }).nullable(),
  /** CAMT only: what the statement says about itself; `null` for a CSV file. */
  statement: z
    .object({
      /** Closing balance `CLBD` of the newest statement in the file. */
      closingBalance: z.object({ amountCents: centsSchema, date: dateSchema }).nullable(),
      /** True when the confirmation stores it as "Saldo laut Bank" (not older than the stored one). */
      updatesBankBalance: z.boolean(),
      /** Entries not booked yet (`PDNG`, `INFO`): skipped, not imported. */
      pendingSkipped: z.number().int().min(0),
      /**
       * Opening balance + booked entries = closing balance, for every statement that states
       * both balances; `null` when no statement does. `false` is a warning, not a blocker.
       */
      balancesAddUp: z.boolean().nullable(),
    })
    .nullable()
    .default(null),
  /**
   * New lines dated on or before the last booking day imported in another format into this
   * account (a change of format, e.g. N26-CSV → CAMT.053): they may already be there under a
   * different fingerprint. Left out unless the confirmation names them in `include`; until
   * then they count as `rowsDuplicate` and are in neither `rowsNew` nor the sums.
   */
  possiblyExisting: z
    .object({
      count: z.number().int().min(1),
      /** The last booking day imported in another format. */
      through: dateSchema,
      /** Oldest first – at most 500; `count` counts all of them. */
      rows: z.array(importPreviewRowSchema).max(500),
    })
    .nullable()
    .default(null),
});
export type ImportPreview = z.infer<typeof importPreviewResponseSchema>;

/** Limits of one import file. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 20_000;

export const bankImportSchema = z.object({
  id: idSchema,
  accountId: idSchema,
  profile: importProfileSchema,
  /** The uploaded file, kept unchanged (R-BANK-05, BNK-03). */
  file: fileRefSchema,
  ...importCountsShape,
  importedAt: instantSchema,
  importedByName: z.string().nullable(),
});
export type BankImport = z.infer<typeof bankImportSchema>;

/**
 * `POST /bank/imports` – multipart: `file`, `accountId`, `sha256` (from the preview; a different
 * file is refused with `BANK_IMPORT_FILE_CHANGED`). Stores the file and the new lines in one
 * transaction; lines already there are skipped (R-BANK-03). Answers with the import.
 */
export const confirmImportFieldsSchema = z.object({
  accountId: idSchema,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /**
   * Lines of `possiblyExisting` to take over after all, comma-separated (`3,7,12`). A number that
   * is not one of them is refused (`VALIDATION_FAILED`, path `include`).
   */
  include: z
    .string()
    .max(200_000)
    .regex(/^[1-9][0-9]{0,5}(,[1-9][0-9]{0,5})*$/)
    .optional(),
});

/** `GET /bank/imports` – newest first (BNK-03). `GET /bank/imports/:id/file` delivers the file. */
export const bankImportListQuerySchema = pageQuerySchema.extend({
  accountId: idSchema.optional(),
});
export const bankImportListResponseSchema = pageOf(bankImportSchema);

export const BANKING_ERROR_CODES = [
  /** 409 – the name is already used by another account of the workspace. */
  'BANK_ACCOUNT_NAME_TAKEN',
  /** 409 – the IBAN cannot change once the account has transactions. */
  'BANK_ACCOUNT_IBAN_LOCKED',
  /** 409 – a built-in account cannot be archived; an account with open transactions neither. */
  'BANK_ACCOUNT_NOT_ARCHIVABLE',
  /** 409 – the account is archived. */
  'BANK_ACCOUNT_ARCHIVED',
  /** 409 – only bank accounts with an import profile take a CSV file. */
  'BANK_ACCOUNT_NOT_IMPORTABLE',
  /** 409 – the entry would take a cash box below 0. */
  'BANK_CASH_BALANCE_NEGATIVE',
  /** 422 – a cash entry dated back needs a reason (R-GOBD-08). Details: `days`, `limitDays`. */
  'BANK_CASH_LATE_REASON_REQUIRED',
  /** 409 – something is allocated to the transaction; release it first. */
  'BANK_TRANSACTION_ALLOCATED',
  /** 409 – the transaction is ignored and takes no allocation; take it back first. */
  'BANK_TRANSACTION_IGNORED',
  /**
   * 422 – the header line is not the one of the profile, or for `custom_csv` not the one of the
   * stored mapping (R-BANK-01); `details.expected`, `details.found`.
   */
  'BANK_IMPORT_HEADER_MISMATCH',
  /** 422 – not UTF-8 text, or no line besides the header. */
  'BANK_IMPORT_UNREADABLE',
  /** 422 – more than `MAX_IMPORT_ROWS` lines. */
  'BANK_IMPORT_TOO_MANY_ROWS',
  /** 409 – the confirmed file is not the one that was previewed. */
  'BANK_IMPORT_FILE_CHANGED',
  /** 422 – a ZIP archive: unpack it and upload the statement inside. */
  'BANK_IMPORT_ARCHIVE',
  /** 422 – the file is in another format than the account's import profile; `details` see below. */
  'BANK_IMPORT_FORMAT_MISMATCH',
  /** 422 – XML, but not a camt.053 statement in a version BillJack reads (.02, .04, .08). */
  'BANK_IMPORT_FORMAT_UNSUPPORTED',
  /** 422 – not well-formed XML, a DTD or entity declaration, nesting too deep, or no statement. */
  'BANK_IMPORT_XML_INVALID',
  /** 422 – the statement names no IBAN, several accounts, or another IBAN than the account's. */
  'BANK_IMPORT_ACCOUNT_MISMATCH',
  /** 422 – an account or an entry in another currency than EUR. */
  'BANK_IMPORT_CURRENCY_UNSUPPORTED',
  /** 409 – `custom_csv`: the account has no column mapping yet; set one first. */
  'BANK_IMPORT_MAPPING_MISSING',
  /**
   * 422 – `custom_csv`: a line cannot be read with the mapping (date, amount, currency, columns);
   * the whole file is refused. `details`: `importRowUnreadableErrorDetailsSchema`.
   */
  'BANK_IMPORT_ROW_UNREADABLE',
  /** 409 – the account has movements in the stretch, so "no movements" would be untrue. */
  'BANK_COVERAGE_HAS_MOVEMENTS',
  /** 409 – the confirmation was taken back already. */
  'BANK_COVERAGE_ALREADY_WITHDRAWN',
  /** 409 – a withdrawal row cannot be taken back; confirm the stretch again instead. */
  'BANK_COVERAGE_NOT_CONFIRMATION',
] as const;
export type BankingErrorCode = (typeof BANKING_ERROR_CODES)[number];

/** `details` of `BANK_IMPORT_FORMAT_MISMATCH`: the account's profile and what the file is. */
export const importFormatMismatchErrorDetailsSchema = z.object({
  expected: importProfileSchema,
  found: z.enum(IMPORT_FILE_FORMATS),
});
export type ImportFormatMismatchErrorDetails = z.infer<
  typeof importFormatMismatchErrorDetailsSchema
>;
