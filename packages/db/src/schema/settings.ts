// Tables of the settings module (docs/data-model.md §3). Only `apps/api/src/modules/settings`
// reads and writes them. 🔒 = append-only, guarded by triggers (migration 0005_stammdaten_guards).
import {
  DEFAULT_LAYOUT_SETTINGS,
  DEFAULT_COVERAGE_GAP_DAYS,
  DEFAULT_STALE_IMPORT_DAYS,
  DEFAULT_WRITEOFF_LIMIT_CENTS,
  DOCUMENT_FONTS,
  INCOME_TYPES,
  MAX_COVERAGE_GAP_DAYS,
  MAX_STALE_IMPORT_DAYS,
  MAX_WRITEOFF_LIMIT_CENTS,
  LOGO_POSITIONS,
  SETTINGS_AREAS,
  TAX_REGIMES,
  TEXT_TEMPLATE_KINDS,
} from '@billjack/contracts';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { createdAt, id, tenantPolicy, updatedAt } from './_shared.ts';
import { users, workspaces } from './identity.ts';
import { files } from './kernel.ts';

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspaces.id);

const inList = (values: readonly string[]) =>
  sql.raw(values.map((value) => `'${value}'`).join(', '));

/** Units for line items and products (SET-07). Positions store the label as text. */
export const units = pgTable(
  'units',
  {
    id: id(),
    workspaceId: workspaceId(),
    label: text('label').notNull(),
    sort: integer('sort').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex('units_workspace_label_unique').on(t.workspaceId, t.label), tenantPolicy()],
);

/** One row per workspace, created with the first save (SET-01, SET-02, SET-07). */
export const companyProfile = pgTable(
  'company_profile',
  {
    workspaceId: workspaceId().primaryKey(),
    name: text('name'),
    nameAddition: text('name_addition'),
    owner: text('owner'),
    legalForm: text('legal_form'),
    street: text('street'),
    zip: text('zip'),
    city: text('city'),
    /** ISO 3166-1 alpha-2 */
    country: text('country').notNull().default('DE'),
    phone: text('phone'),
    email: text('email'),
    website: text('website'),
    taxNumber: text('tax_number'),
    vatId: text('vat_id'),
    logoFileId: uuid('logo_file_id').references(() => files.id),
    defaultPaymentTermDays: integer('default_payment_term_days').notNull().default(14),
    defaultUnitId: uuid('default_unit_id').references(() => units.id, { onDelete: 'set null' }),
    /** Private accounts of the owner: transfers to and from them are deposits and withdrawals. */
    ownPrivateIbans: text('own_private_ibans')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Up to which rest a difference may be written off (R-ZUO-04); 0 = never. */
    writeoffLimitCents: integer('writeoff_limit_cents')
      .notNull()
      .default(DEFAULT_WRITEOFF_LIMIT_CENTS),
    /** From how many days without statement a stretch is a gap (R-BANK-07). */
    coverageGapDays: integer('coverage_gap_days').notNull().default(DEFAULT_COVERAGE_GAP_DAYS),
    /** After how many days the last import is stale (R-BANK-07). */
    staleImportDays: integer('stale_import_days').notNull().default(DEFAULT_STALE_IMPORT_DAYS),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('company_profile_country_check', sql`${t.country} ~ '^[A-Z]{2}$'`),
    check('company_profile_payment_term_check', sql`${t.defaultPaymentTermDays} between 0 and 365`),
    check(
      'company_profile_writeoff_limit_check',
      sql`${t.writeoffLimitCents} between 0 and ${sql.raw(String(MAX_WRITEOFF_LIMIT_CENTS))}`,
    ),
    check(
      'company_profile_coverage_gap_days_check',
      sql`${t.coverageGapDays} between 1 and ${sql.raw(String(MAX_COVERAGE_GAP_DAYS))}`,
    ),
    check(
      'company_profile_stale_import_days_check',
      sql`${t.staleImportDays} between 1 and ${sql.raw(String(MAX_STALE_IMPORT_DAYS))}`,
    ),
    tenantPolicy(),
  ],
);

/** Bank accounts of the company; at most one is printed on documents (SET-03). */
export const companyBankDetails = pgTable(
  'company_bank_details',
  {
    id: id(),
    workspaceId: workspaceId(),
    bankName: text('bank_name').notNull(),
    /** Without spaces, upper case. */
    iban: text('iban').notNull(),
    bic: text('bic'),
    holder: text('holder').notNull(),
    showOnDocuments: boolean('show_on_documents').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('company_bank_details_one_on_documents')
      .on(t.workspaceId)
      .where(sql`${t.showOnDocuments}`),
    check('company_bank_details_iban_check', sql`${t.iban} ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'`),
    tenantPolicy(),
  ],
);

/** Letterhead (SET-06). One row per workspace, created with the first save. */
export const layoutSettings = pgTable(
  'layout_settings',
  {
    workspaceId: workspaceId().primaryKey(),
    logoPosition: text('logo_position', { enum: LOGO_POSITIONS })
      .notNull()
      .default(DEFAULT_LAYOUT_SETTINGS.logoPosition),
    accentColor: text('accent_color').notNull().default(DEFAULT_LAYOUT_SETTINGS.accentColor),
    font: text('font', { enum: DOCUMENT_FONTS }).notNull().default(DEFAULT_LAYOUT_SETTINGS.font),
    footerCompany: boolean('footer_company').notNull().default(true),
    footerContact: boolean('footer_contact').notNull().default(true),
    footerBank: boolean('footer_bank').notNull().default(true),
    returnAddressLine: boolean('return_address_line').notNull().default(true),
    foldMarks: boolean('fold_marks').notNull().default(false),
    /** R-PAY-01: the default of the GiroCode switch of new invoice drafts. */
    paymentCode: boolean('payment_code').notNull().default(DEFAULT_LAYOUT_SETTINGS.paymentCode),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check(
      'layout_settings_logo_position_check',
      sql`${t.logoPosition} in (${inList(LOGO_POSITIONS)})`,
    ),
    check('layout_settings_font_check', sql`${t.font} in (${inList(DOCUMENT_FONTS)})`),
    check('layout_settings_accent_color_check', sql`${t.accentColor} ~ '^#[0-9a-f]{6}$'`),
    tenantPolicy(),
  ],
);

/** Header, footer and mail texts with placeholders (SET-05); the notice of R-KU-02. */
export const textTemplates = pgTable(
  'text_templates',
  {
    id: id(),
    workspaceId: workspaceId(),
    kind: text('kind', { enum: TEXT_TEMPLATE_KINDS }).notNull(),
    name: text('name').notNull(),
    /** Mail templates only. */
    subject: text('subject'),
    body: text('body').notNull(),
    isDefault: boolean('is_default').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('text_templates_one_default_per_kind')
      .on(t.workspaceId, t.kind)
      .where(sql`${t.isDefault}`),
    index('text_templates_workspace_kind_idx').on(t.workspaceId, t.kind),
    check('text_templates_kind_check', sql`${t.kind} in (${inList(TEXT_TEMPLATE_KINDS)})`),
    tenantPolicy(),
  ],
);

/** 🔒 Change log of the settings: one row per changed field (SET-11, R-GOBD-10). */
export const settingsChanges = pgTable(
  'settings_changes',
  {
    id: id(),
    workspaceId: workspaceId(),
    area: text('area', { enum: SETTINGS_AREAS }).notNull(),
    field: text('field').notNull(),
    /** As a person would read it; `null` = was empty / is empty. Never a secret. */
    oldValue: text('old_value'),
    newValue: text('new_value'),
    changedBy: uuid('changed_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('settings_changes_workspace_idx').on(t.workspaceId, t.id),
    check('settings_changes_area_check', sql`${t.area} in (${inList(SETTINGS_AREAS)})`),
    tenantPolicy(),
  ],
);

/**
 * 🔒 Tax status as a time series (SET-16, R-KU-03). Rows are only added. The status on
 * a day is the row with the latest `valid_from` on or before it; of two rows with the same
 * `valid_from` the later `id` (UUIDv7 = later recorded) counts.
 */
export const taxStatusPeriods = pgTable(
  'tax_status_periods',
  {
    id: id(),
    workspaceId: workspaceId(),
    validFrom: date('valid_from', { mode: 'string' }).notNull(),
    regime: text('regime', { enum: TAX_REGIMES }).notNull(),
    isFoundingYear: boolean('is_founding_year').notNull().default(false),
    incomeType: text('income_type', { enum: INCOME_TYPES }).notNull(),
    /** Prepared for standard taxation: `cash` | `accrual`. */
    vatAccounting: text('vat_accounting'),
    /** Prepared for standard taxation: `none` | `quarter` | `month`. */
    filingPeriod: text('filing_period').notNull().default('none'),
    /** Year of a waiver of the small-business regime (R-KU-11). */
    waiverYear: integer('waiver_year'),
    reason: text('reason').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    index('tax_status_periods_workspace_idx').on(t.workspaceId, t.validFrom, t.id),
    check('tax_status_periods_regime_check', sql`${t.regime} in (${inList(TAX_REGIMES)})`),
    check(
      'tax_status_periods_income_type_check',
      sql`${t.incomeType} in (${inList(INCOME_TYPES)})`,
    ),
    check(
      'tax_status_periods_vat_accounting_check',
      sql`${t.vatAccounting} is null or ${t.vatAccounting} in ('cash', 'accrual')`,
    ),
    check(
      'tax_status_periods_filing_period_check',
      sql`${t.filingPeriod} in ('none', 'quarter', 'month')`,
    ),
    tenantPolicy(),
  ],
);
