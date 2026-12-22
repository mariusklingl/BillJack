import { z } from 'zod';
import {
  bicSchema,
  centsSchema,
  countryCodeSchema,
  ibanSchema,
  idSchema,
  instantSchema,
  nullableTextSchema,
  textSchema,
} from '../common.ts';
import { fileRefSchema } from '../kernel/files.ts';
import { INCOME_TYPES, TAX_REGIMES } from './tax-status.ts';

// Company profile and bank details (SET-01, SET-03, SET-07; screen SCR-70).
// Routes live under `/api/v1/settings`. Reading needs `read`, changing needs `manage`.

/**
 * What a document needs from the company before it can be finalized (R-RE-02): the name, the
 * address (street, zip, city), a tax number or VAT id, and a tax status for today (R-KU-12).
 */
export const COMPANY_REQUIREMENTS = ['name', 'address', 'tax_id', 'tax_status'] as const;
export const companyRequirementSchema = z.enum(COMPANY_REQUIREMENTS);
export type CompanyRequirement = z.infer<typeof companyRequirementSchema>;

/**
 * The default of the write-off limit (R-ZUO-04): up to this rest a person may close an open
 * amount without money, with a reason. 1,00 € unless the workspace changes it.
 */
export const DEFAULT_WRITEOFF_LIMIT_CENTS = 100;
/** The highest limit a workspace can set: 50,00 €. */
export const MAX_WRITEOFF_LIMIT_CENTS = 5000;

/** How many days without a statement make a gap (R-BANK-07): default, lowest, highest. */
export const DEFAULT_COVERAGE_GAP_DAYS = 10;
export const MIN_COVERAGE_GAP_DAYS = 1;
export const MAX_COVERAGE_GAP_DAYS = 90;
/** After how many days without a new statement an account counts as stale (R-BANK-07). */
export const DEFAULT_STALE_IMPORT_DAYS = 14;
export const MIN_STALE_IMPORT_DAYS = 1;
export const MAX_STALE_IMPORT_DAYS = 180;

const companyFields = {
  name: nullableTextSchema(160),
  nameAddition: nullableTextSchema(160),
  owner: nullableTextSchema(160),
  legalForm: nullableTextSchema(80),
  street: nullableTextSchema(160),
  zip: nullableTextSchema(16),
  city: nullableTextSchema(120),
  country: countryCodeSchema,
  phone: nullableTextSchema(40),
  email: z.email().max(254).nullable(),
  website: nullableTextSchema(200),
  /** German tax number as written by the tax office, e.g. `12/345/67890`. */
  taxNumber: nullableTextSchema(40),
  vatId: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}[A-Z0-9]{2,12}$/)
    .nullable(),
  /** Days until an invoice is due unless the contact says otherwise (SET-07). */
  defaultPaymentTermDays: z.number().int().min(0).max(365),
  defaultUnitId: idSchema.nullable(),
  /**
   * Up to which rest a difference may be written off (R-ZUO-04, ALC-04), in cents: 0 to
   * `MAX_WRITEOFF_LIMIT_CENTS`; 0 switches writing off off. Default `DEFAULT_WRITEOFF_LIMIT_CENTS`.
   */
  writeoffLimitCents: centsSchema.min(0).max(MAX_WRITEOFF_LIMIT_CENTS),
  /** From how many days without statement a stretch is a gap (R-BANK-07, 1–90, default 10). */
  coverageGapDays: z.number().int().min(MIN_COVERAGE_GAP_DAYS).max(MAX_COVERAGE_GAP_DAYS),
  /** After how many days the last import is stale (R-BANK-07, 1–180, default 14). */
  staleImportDays: z.number().int().min(MIN_STALE_IMPORT_DAYS).max(MAX_STALE_IMPORT_DAYS),
};

/**
 * `GET /settings/company`. A workspace without a saved profile answers with empty fields.
 * `ownPrivateIbans` is present only for callers with `manage`: they mark transfers
 * between business and private accounts and are nobody else's business.
 */
export const companyProfileSchema = z.object({
  ...companyFields,
  logo: fileRefSchema.nullable(),
  ownPrivateIbans: z.array(z.string()).optional(),
  /** Empty when the profile is complete (`checkCompanyComplete`). */
  missing: z.array(companyRequirementSchema),
  updatedAt: instantSchema.nullable(),
});
export type CompanyProfile = z.infer<typeof companyProfileSchema>;

/** `PUT /settings/company` – the whole profile except the logo. */
export const updateCompanyProfileRequestSchema = z.object({
  ...companyFields,
  ownPrivateIbans: z.array(ibanSchema).max(10),
});

/**
 * `PUT /settings/company/logo` takes `multipart/form-data` with one part `file`
 * (PNG or JPEG, at most `MAX_LOGO_BYTES`) and answers with the profile.
 * `DELETE /settings/company/logo` removes the reference; the stored file stays (🔒).
 */
export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg'] as const;
export const MAX_LOGO_BYTES = 2 * 1024 * 1024;
/**
 * Pixel limits of the logo. A logo is printed about 60 mm wide; 4000 pixels per side and
 * 4 megapixels in all are far more than print needs and keep decoding it cheap.
 */
export const MAX_LOGO_SIDE_PX = 4000;
export const MAX_LOGO_PIXELS = 4_000_000;

export const companyBankDetailSchema = z.object({
  id: idSchema,
  bankName: z.string(),
  iban: z.string(),
  bic: z.string().nullable(),
  holder: z.string(),
  /** At most one account is printed in the footer of documents. */
  showOnDocuments: z.boolean(),
});
export type CompanyBankDetail = z.infer<typeof companyBankDetailSchema>;

/** `GET /settings/bank-details` */
export const companyBankDetailsResponseSchema = z.object({
  items: z.array(companyBankDetailSchema),
});

/** `POST /settings/bank-details` and `PATCH /settings/bank-details/:id` (whole record). */
export const companyBankDetailRequestSchema = z.object({
  bankName: textSchema(120),
  iban: ibanSchema,
  bic: bicSchema.nullable(),
  holder: textSchema(160),
  showOnDocuments: z.boolean(),
});

/**
 * The sender as a document stores it when it is finalized (snapshot, R-RE-03): later changes
 * of the settings never alter an old document. Built by `settings/public.ts`.
 */
export const issuerSnapshotSchema = z.object({
  name: z.string(),
  nameAddition: z.string().nullable(),
  owner: z.string().nullable(),
  legalForm: z.string().nullable(),
  addressLines: z.array(z.string()),
  country: countryCodeSchema,
  phone: z.string().nullable(),
  email: z.string().nullable(),
  website: z.string().nullable(),
  taxNumber: z.string().nullable(),
  vatId: z.string().nullable(),
  bank: z
    .object({
      bankName: z.string(),
      iban: z.string(),
      bic: z.string().nullable(),
      holder: z.string(),
    })
    .nullable(),
  logoFileId: idSchema.nullable(),
  /** The tax status on the date the document refers to (R-KU-03). */
  taxStatus: z.object({
    periodId: idSchema,
    regime: z.enum(TAX_REGIMES),
    incomeType: z.enum(INCOME_TYPES),
  }),
  /** The notice of R-KU-02; `null` outside the small-business regime. */
  smallBusinessNotice: z.string().nullable(),
});
export type IssuerSnapshot = z.infer<typeof issuerSnapshotSchema>;

export const SETTINGS_ERROR_CODES = [
  /** The profile lacks what `COMPANY_REQUIREMENTS` lists; `details.missing` names it. */
  'COMPANY_INCOMPLETE',
  /** Standard taxation is prepared in the data model but not available yet (SET-02). */
  'TAX_REGIME_NOT_AVAILABLE',
  /** The next number may only grow (R-NUM-04). */
  'NUMBER_SEQUENCE_NOT_INCREASING',
  /** The format lacks `%NUMBER` or uses an unknown variable (R-NUM-03). */
  'NUMBER_FORMAT_INVALID',
  /** The default template of a kind and the small-business notice cannot be deleted. */
  'TEXT_TEMPLATE_REQUIRED',
] as const;
export type SettingsErrorCode = (typeof SETTINGS_ERROR_CODES)[number];
