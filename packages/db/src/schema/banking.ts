// Tables of the banking module (docs/data-model.md §6). Only `apps/api/src/modules/banking`
// reads and writes them. 🔒 A transaction only lets `open_cents`, `state` and `note` change, an
// import nothing at all; neither can be deleted (migration 0011_banking_guards, R-BANK-05). A
// column mapping is append-only as well (`bank_import_mappings_guards`).
import {
  COVERAGE_CONFIRMATION_KINDS,
  IMPORT_PROFILES,
  MAX_COVERAGE_CONFIRMATION_DAYS,
  PAYMENT_ACCOUNT_KINDS,
  SYSTEM_PAYMENT_ACCOUNTS,
  TRANSACTION_IGNORE_REASONS,
  TRANSACTION_STATES,
  TRANSACTION_TYPES,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  bigint,
  char,
  check,
  date,
  index,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, instant, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const cents = (name: string) => bigint(name, { mode: 'number' });

export const paymentAccounts = pgTable(
  'payment_accounts',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    kind: text('kind', { enum: PAYMENT_ACCOUNT_KINDS }).notNull(),
    /** Set for the two built-in accounts („Barkasse“, „Privat bezahlt“). */
    systemKey: text('system_key', { enum: SYSTEM_PAYMENT_ACCOUNTS }),
    currency: char('currency', { length: 3 }).notNull().default('EUR'),
    /** Reserved for double-entry bookkeeping later (SKR account number). */
    ledgerAccountNo: text('ledger_account_no'),
    /** Normalized: upper case, no spaces. */
    iban: text('iban'),
    importProfile: text('import_profile', { enum: IMPORT_PROFILES }),
    openingBalanceCents: cents('opening_balance_cents').notNull().default(0),
    openingDate: date('opening_date', { mode: 'string' }),
    /** "Saldo laut Bank" – for comparison only (R-BANK-06). */
    bankBalanceCents: cents('bank_balance_cents'),
    bankBalanceDate: date('bank_balance_date', { mode: 'string' }),
    archivedAt: instant('archived_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('payment_accounts_workspace_name_unique').on(t.workspaceId, sql`lower(${t.name})`),
    uniqueIndex('payment_accounts_workspace_system_unique').on(t.workspaceId, t.systemKey),
    check('payment_accounts_kind_check', sql`${t.kind} in ('bank', 'cash', 'private')`),
    check(
      'payment_accounts_system_key_check',
      sql`${t.systemKey} is null or (${t.systemKey} in ('cash', 'private') and ${t.systemKey} = ${t.kind})`,
    ),
    check('payment_accounts_currency_check', sql`${t.currency} = 'EUR'`),
    check(
      'payment_accounts_import_profile_check',
      sql`${t.importProfile} is null
        or (${t.kind} = 'bank' and ${t.importProfile} in ('n26_csv', 'camt053', 'custom_csv'))`,
    ),
    check(
      'payment_accounts_iban_check',
      sql`${t.iban} is null or (${t.kind} = 'bank' and ${t.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$')`,
    ),
    check(
      'payment_accounts_bank_balance_check',
      sql`(${t.bankBalanceCents} is null) = (${t.bankBalanceDate} is null)`,
    ),
    tenantPolicy(),
  ],
);

/**
 * 🔒 The column mapping of an account with the profile `custom_csv`. Append-only:
 * a changed mapping is a new row, the newest (`valid_from`, then `id`) is valid; nothing is ever
 * changed or deleted (migration `bank_import_mappings_guards`).
 */
export const bankImportMappings = pgTable(
  'bank_import_mappings',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => paymentAccounts.id),
    /** `bankCsvMappingSchema` of the contracts, checked before it is written. */
    mapping: jsonb('mapping').notNull(),
    /** The header line of the file the mapping was made from, as written there. */
    header: jsonb('header').notNull(),
    /** SHA-256 over the normalized header cells (trimmed, lower case, in order). */
    headerSignature: text('header_signature').notNull(),
    validFrom: instant('valid_from').notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('bank_import_mappings_workspace_account_idx').on(
      t.workspaceId,
      t.accountId,
      t.validFrom,
      t.id,
    ),
    check('bank_import_mappings_mapping_check', sql`jsonb_typeof(${t.mapping}) = 'object'`),
    check('bank_import_mappings_header_check', sql`jsonb_typeof(${t.header}) = 'array'`),
    check('bank_import_mappings_signature_check', sql`${t.headerSignature} ~ '^[0-9a-f]{64}$'`),
    tenantPolicy(),
  ],
);

/**
 * 🔒 "No movements from … to …" for a bank account (R-BANK-07): a person says
 * that a stretch without statement is really empty. Append-only: taking a confirmation back is a
 * row of its own (`kind = 'withdrawn'`, `withdraws_id` names the confirmed row, same stretch);
 * nothing is changed or deleted (migration `bank_coverage_confirmations_guards`).
 */
export const bankCoverageConfirmations = pgTable(
  'bank_coverage_confirmations',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => paymentAccounts.id),
    fromDate: date('from_date', { mode: 'string' }).notNull(),
    toDate: date('to_date', { mode: 'string' }).notNull(),
    kind: text('kind', { enum: COVERAGE_CONFIRMATION_KINDS }).notNull(),
    /** For `withdrawn`: the confirmation taken back. At most one withdrawal per confirmation. */
    withdrawsId: uuid('withdraws_id'),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      columns: [t.withdrawsId],
      foreignColumns: [t.id],
      name: 'bank_coverage_confirmations_withdraws_fk',
    }),
    index('bank_coverage_confirmations_workspace_account_idx').on(
      t.workspaceId,
      t.accountId,
      t.fromDate,
    ),
    uniqueIndex('bank_coverage_confirmations_withdraws_unique').on(t.withdrawsId),
    check('bank_coverage_confirmations_kind_check', sql`${t.kind} in ('confirmed', 'withdrawn')`),
    check(
      'bank_coverage_confirmations_range_check',
      sql`${t.fromDate} <= ${t.toDate}
        and ${t.toDate} - ${t.fromDate} < ${sql.raw(String(MAX_COVERAGE_CONFIRMATION_DAYS))}`,
    ),
    // A confirmation names nothing; a withdrawal names the confirmation it takes back.
    check(
      'bank_coverage_confirmations_withdraws_check',
      sql`(${t.kind} = 'confirmed' and ${t.withdrawsId} is null)
        or (${t.kind} = 'withdrawn' and ${t.withdrawsId} is not null)`,
    ),
    tenantPolicy(),
  ],
);

/** 🔒 One uploaded file that was taken over. Append-only. */
export const bankImports = pgTable(
  'bank_imports',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => paymentAccounts.id),
    /** The file as uploaded; its hash lives in `files`. */
    fileId: uuid('file_id')
      .notNull()
      .references(() => files.id),
    profile: text('profile', { enum: IMPORT_PROFILES }).notNull(),
    /** `custom_csv`: the mapping the file was read with. */
    mappingId: uuid('mapping_id').references(() => bankImportMappings.id),
    rowsTotal: integer('rows_total').notNull(),
    rowsNew: integer('rows_new').notNull(),
    rowsDuplicate: integer('rows_duplicate').notNull(),
    rowsInvalid: integer('rows_invalid').notNull(),
    /** Booking dates of the readable lines. */
    periodFrom: date('period_from', { mode: 'string' }),
    periodTo: date('period_to', { mode: 'string' }),
    /**
     * R-BANK-07: the periods the statements of the file name, one `{ "from", "to" }` per statement
     * (camt.053 with several statements). NULL: the file covers `period_from … period_to`.
     */
    statementPeriods: jsonb('statement_periods'),
    /** Of the new lines. */
    inCents: cents('in_cents').notNull().default(0),
    outCents: cents('out_cents').notNull().default(0),
    balanceBeforeCents: cents('balance_before_cents').notNull(),
    balanceAfterCents: cents('balance_after_cents').notNull(),
    /** R-GOBD-04: bank statements are kept 8 years from the end of the year. */
    retentionClass: text('retention_class').notNull().default('bank_statement'),
    retainUntil: date('retain_until', { mode: 'string' }).notNull(),
    importedAt: instant('imported_at').notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
  },
  (t) => [
    index('bank_imports_workspace_account_idx').on(t.workspaceId, t.accountId, t.importedAt),
    check('bank_imports_profile_check', sql`${t.profile} in ('n26_csv', 'camt053', 'custom_csv')`),
    // Only a `custom_csv` import is read with a mapping.
    check('bank_imports_mapping_check', sql`${t.mappingId} is null or ${t.profile} = 'custom_csv'`),
    check(
      'bank_imports_counts_check',
      sql`${t.rowsNew} >= 0 and ${t.rowsDuplicate} >= 0 and ${t.rowsInvalid} >= 0
        and ${t.rowsTotal} = ${t.rowsNew} + ${t.rowsDuplicate} + ${t.rowsInvalid}`,
    ),
    check('bank_imports_sums_check', sql`${t.inCents} >= 0 and ${t.outCents} <= 0`),
    check(
      'bank_imports_statement_periods_check',
      sql`${t.statementPeriods} is null or jsonb_typeof(${t.statementPeriods}) = 'array'`,
    ),
    tenantPolicy(),
  ],
);

/** 🔒 A movement on a payment account: imported or entered by hand. */
export const transactions = pgTable(
  'transactions',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id')
      .notNull()
      .references(() => paymentAccounts.id),
    /** NULL = entered by hand. */
    importId: uuid('import_id').references(() => bankImports.id),
    bookingDate: date('booking_date', { mode: 'string' }).notNull(),
    valueDate: date('value_date', { mode: 'string' }),
    counterpartyName: text('counterparty_name'),
    /** Normalized: upper case, no spaces. */
    counterpartyIban: text('counterparty_iban'),
    type: text('type', { enum: TRANSACTION_TYPES }).notNull(),
    reference: text('reference'),
    /** Signed: negative = money out. */
    amountCents: cents('amount_cents').notNull(),
    /** Empty in CSV imports; camt.053: the bank's reference, end-to-end ID and mandate. */
    bankTxId: text('bank_tx_id'),
    endToEndId: text('end_to_end_id'),
    mandateRef: text('mandate_ref'),
    /** Foreign currency of a card payment (BNK-07): minor units, ISO code, rate as written. */
    originalAmountCents: cents('original_amount_cents'),
    originalCurrency: char('original_currency', { length: 3 }),
    exchangeRate: text('exchange_rate'),
    /** R-BANK-02: SHA-256 over the normalized columns; identical lines of a file count up. */
    fingerprint: text('fingerprint'),
    fingerprintSeq: integer('fingerprint_seq'),
    /** The line as delivered: column name → value (R-BANK-05). */
    raw: jsonb('raw'),
    /** Not allocated yet, as a positive amount: 0 … |amount_cents|. */
    openCents: cents('open_cents').notNull(),
    state: text('state', { enum: TRANSACTION_STATES }).notNull().default('open'),
    /**
     * R-EUR-05: why the line is ignored (`TRANSACTION_IGNORE_REASONS`); `legacy` for lines ignored
     * before a reason was asked. Set exactly while `state = 'ignored'` (checked by the constraint
     * `transactions_ignore_state_check` of migration `transaction_ignore_reason_guards`).
     */
    ignoreReason: text('ignore_reason', { enum: TRANSACTION_IGNORE_REASONS }),
    /** The text of the reason `other`. */
    ignoreNote: text('ignore_note'),
    /**
     * R-GOBD-08: why a movement of a cash box was entered late. Written once with the movement –
     * the guard of the table lets it never change.
     */
    lateReason: text('late_reason'),
    note: text('note'),
    /** Lower-case text the list searches in: counterparty and reference. */
    searchText: text('search_text').notNull().default(''),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    // R-BANK-03: a line is new only if (account, fingerprint, sequence) does not exist yet.
    uniqueIndex('transactions_account_fingerprint_unique').on(
      t.accountId,
      t.fingerprint,
      t.fingerprintSeq,
    ),
    index('transactions_workspace_account_date_idx').on(
      t.workspaceId,
      t.accountId,
      t.bookingDate,
      t.id,
    ),
    index('transactions_workspace_state_idx').on(t.workspaceId, t.state, t.bookingDate),
    index('transactions_workspace_iban_idx').on(t.workspaceId, t.counterpartyIban),
    index('transactions_import_idx').on(t.importId),
    check(
      'transactions_type_check',
      sql`${t.type} in ('transfer', 'direct_debit', 'card', 'card_refund', 'reward', 'fee', 'cash', 'other')`,
    ),
    check(
      'transactions_state_check',
      sql`${t.state} in ('open', 'partial', 'allocated', 'ignored')`,
    ),
    check('transactions_amount_check', sql`${t.amountCents} <> 0`),
    check(
      'transactions_ignore_reason_check',
      sql`(${t.ignoreReason} is null and ${t.ignoreNote} is null)
        or (${t.ignoreReason} is not null
            and ${t.ignoreReason} in ('own_transfer', 'bank_duplicate', 'private', 'other', 'legacy')
            and (${t.ignoreReason} <> 'other' or ${t.ignoreNote} is not null)
            and (${t.ignoreNote} is null or length(${t.ignoreNote}) between 1 and 500))`,
    ),
    // The open amount follows the state.
    check(
      'transactions_open_check',
      sql`(${t.state} in ('open', 'ignored') and ${t.openCents} = abs(${t.amountCents}))
        or (${t.state} = 'partial' and ${t.openCents} > 0 and ${t.openCents} < abs(${t.amountCents}))
        or (${t.state} = 'allocated' and ${t.openCents} = 0)`,
    ),
    // Only a movement entered by hand can be a late entry.
    check(
      'transactions_late_reason_check',
      sql`${t.lateReason} is null
        or (${t.importId} is null and length(${t.lateReason}) between 1 and 500)`,
    ),
    // Imported lines carry fingerprint, sequence and raw line; manual entries none of them.
    check(
      'transactions_origin_check',
      sql`(${t.importId} is null and ${t.fingerprint} is null and ${t.fingerprintSeq} is null and ${t.raw} is null)
        or (${t.importId} is not null and ${t.fingerprint} is not null
            and ${t.fingerprintSeq} is not null and ${t.fingerprint} ~ '^[0-9a-f]{64}$'
            and ${t.fingerprintSeq} >= 1 and ${t.raw} is not null)`,
    ),
    check(
      'transactions_original_check',
      sql`(${t.originalAmountCents} is null and ${t.originalCurrency} is null and ${t.exchangeRate} is null)
        or (${t.originalAmountCents} is not null and ${t.originalCurrency} is not null
            and ${t.originalAmountCents} > 0 and ${t.originalCurrency} ~ '^[A-Z]{3}$')`,
    ),
    tenantPolicy(),
  ],
);
