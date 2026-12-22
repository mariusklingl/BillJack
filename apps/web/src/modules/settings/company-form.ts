// The form of the company profile: strings in the fields, the contract schema on submit. An empty
// field becomes `null` (the contract wants `null`, never an empty string).
import {
  companyBankDetailRequestSchema,
  isValidIban,
  MAX_COVERAGE_GAP_DAYS,
  MAX_STALE_IMPORT_DAYS,
  MAX_WRITEOFF_LIMIT_CENTS,
  normalizeIban,
  updateCompanyProfileRequestSchema,
  type CompanyProfile,
} from '@billjack/contracts';
import { z } from 'zod';
import { settingsText } from './settings.messages.ts';

const shape = updateCompanyProfileRequestSchema.shape;
const bankShape = companyBankDetailRequestSchema.shape;

/** The rule of `ibanSchema`, with a German message (the contract's own text is English). */
const iban = z
  .string()
  .max(42)
  .transform(normalizeIban)
  .refine(isValidIban, { error: () => settingsText('ibanInvalid') });

const orNull = (value: string): string | null => (value === '' ? null : value);

/** A text field: trimmed, `""` → `null`, then the rule of the contract. */
const optional = <Target extends z.ZodType<unknown, string | null>>(target: Target) =>
  z.string().trim().transform(orNull).pipe(target);

/** A whole number of days from 1 to `max` – the field holds text. */
const dayCount = (field: 'coverageGapDays' | 'staleImportDays', max: number) => {
  const message = settingsText(
    field === 'coverageGapDays' ? 'coverageGapDaysInvalid' : 'staleImportDaysInvalid',
  );
  return z
    .string()
    .trim()
    .transform((value) => (value === '' ? Number.NaN : Number(value)))
    .pipe(
      z
        .number({ error: () => message })
        .int({ error: () => message })
        .min(1, { error: () => message })
        .max(max, { error: () => message }),
    );
};

export const companyFormSchema = z.object({
  name: optional(shape.name),
  nameAddition: optional(shape.nameAddition),
  owner: optional(shape.owner),
  legalForm: optional(shape.legalForm),
  street: optional(shape.street),
  zip: optional(shape.zip),
  city: optional(shape.city),
  country: z
    .string()
    .trim()
    .transform((value) => value.toUpperCase())
    .pipe(shape.country),
  phone: optional(shape.phone),
  email: optional(shape.email),
  website: optional(shape.website),
  taxNumber: optional(shape.taxNumber),
  vatId: optional(shape.vatId),
  defaultPaymentTermDays: z
    .string()
    .trim()
    .transform((value) => (value === '' ? Number.NaN : Number(value)))
    .pipe(shape.defaultPaymentTermDays),
  /** The write-off limit in cents (R-ZUO-04); the field is a `MoneyInput`, so it holds a number. */
  writeoffLimitCents: z
    .number()
    .nullable()
    .pipe(
      z
        .number({ error: () => settingsText('writeoffLimitInvalid') })
        .int({ error: () => settingsText('writeoffLimitInvalid') })
        .min(0, { error: () => settingsText('writeoffLimitInvalid') })
        .max(MAX_WRITEOFF_LIMIT_CENTS, { error: () => settingsText('writeoffLimitInvalid') }),
    ),
  /** R-BANK-07: days without statement that make a gap / make the last import stale. */
  coverageGapDays: dayCount('coverageGapDays', MAX_COVERAGE_GAP_DAYS),
  staleImportDays: dayCount('staleImportDays', MAX_STALE_IMPORT_DAYS),
  /** One IBAN per line. */
  ownPrivateIbans: z
    .string()
    .transform((value) =>
      value
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== ''),
    )
    .pipe(z.array(iban).max(10)),
});

export type CompanyFormInput = z.input<typeof companyFormSchema>;
export type CompanyFormValues = z.output<typeof companyFormSchema>;

export const COMPANY_FIELDS = Object.keys(companyFormSchema.shape) as (keyof CompanyFormInput)[];

export function companyFormDefaults(profile: CompanyProfile): CompanyFormInput {
  return {
    name: profile.name ?? '',
    nameAddition: profile.nameAddition ?? '',
    owner: profile.owner ?? '',
    legalForm: profile.legalForm ?? '',
    street: profile.street ?? '',
    zip: profile.zip ?? '',
    city: profile.city ?? '',
    country: profile.country,
    phone: profile.phone ?? '',
    email: profile.email ?? '',
    website: profile.website ?? '',
    taxNumber: profile.taxNumber ?? '',
    vatId: profile.vatId ?? '',
    defaultPaymentTermDays: String(profile.defaultPaymentTermDays),
    writeoffLimitCents: profile.writeoffLimitCents,
    coverageGapDays: String(profile.coverageGapDays),
    staleImportDays: String(profile.staleImportDays),
    ownPrivateIbans: (profile.ownPrivateIbans ?? []).join('\n'),
  };
}

export const bankFormSchema = z.object({
  bankName: z.string().trim().pipe(bankShape.bankName),
  holder: z.string().trim().pipe(bankShape.holder),
  iban,
  bic: optional(bankShape.bic),
  showOnDocuments: bankShape.showOnDocuments,
});

export type BankFormInput = z.input<typeof bankFormSchema>;
export type BankFormValues = z.output<typeof bankFormSchema>;

export const BANK_FIELDS = Object.keys(bankFormSchema.shape) as (keyof BankFormInput)[];
