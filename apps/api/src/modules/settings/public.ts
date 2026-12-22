// The ONLY file other modules may import from `settings`: the sender of a document as a ready
// snapshot, completeness of the company data, the tax status on a day, the payment term, the
// default text of a kind, the units, the letterhead and the replacing of placeholders.
import {
  DEFAULT_SMALL_BUSINESS_NOTICE,
  DEFAULT_COVERAGE_GAP_DAYS,
  DEFAULT_STALE_IMPORT_DAYS,
  DEFAULT_WRITEOFF_LIMIT_CENTS,
  type CompanyRequirement,
  type IssuerSnapshot,
  type IncomeType,
  type LayoutSettings,
  type TaxRegime,
  type TextTemplate,
  type TextTemplateKind,
  type Unit,
} from '@billjack/contracts';
import { AppError, type Ctx } from '../../kernel/index.ts';
import { bankDetailOnDocuments, checkCompanyComplete as check } from './company/service.ts';
import { findProfile } from './company/repo.ts';
import { getLayoutSettings as readLayoutSettings } from './layout/service.ts';
import { currentTaxStatus } from './tax-status/service.ts';
import { getDefaultTemplate } from './text-templates/service.ts';
import { listUnits as readUnits } from './units/service.ts';

export { resolvePlaceholders } from '@billjack/domain';

export interface TaxStatusAt {
  readonly periodId: string;
  readonly regime: TaxRegime;
  readonly incomeType: IncomeType;
  readonly isFoundingYear: boolean;
  /** `YYYY-MM-DD` */
  readonly validFrom: string;
}

/** What a document still needs from the company today (R-RE-02, R-KU-12). */
export async function checkCompanyComplete(
  ctx: Ctx,
): Promise<{ complete: boolean; missing: CompanyRequirement[] }> {
  return check(ctx);
}

/** The tax status in force on a day (R-KU-03); `null` when none applies yet. */
export async function getTaxStatusAt(ctx: Ctx, date: string): Promise<TaxStatusAt | null> {
  const period = await currentTaxStatus(ctx, date);
  if (!period) return null;
  return {
    periodId: period.id,
    regime: period.regime,
    incomeType: period.incomeType,
    isFoundingYear: period.isFoundingYear,
    validFrom: period.validFrom,
  };
}

/** Days until an invoice is due unless the contact says otherwise (SET-07). */
export async function getDefaultPaymentTermDays(ctx: Ctx): Promise<number> {
  return (await findProfile(ctx))?.defaultPaymentTermDays ?? 14;
}

/**
 * Up to which rest a difference may be written off, in cents (R-ZUO-04); 1,00 € until the
 * workspace changes it, 0 = writing off is switched off.
 */
export async function getWriteoffLimitCents(ctx: Ctx): Promise<number> {
  return (await findProfile(ctx))?.writeoffLimitCents ?? DEFAULT_WRITEOFF_LIMIT_CENTS;
}

/**
 * The two thresholds of the statement coverage (R-BANK-07): from how many days without statement a
 * stretch is a gap, and after how many days the last import is stale. 10 and 14 until the
 * workspace changes them.
 */
export async function getCoverageSettings(
  ctx: Ctx,
): Promise<{ gapDays: number; staleDays: number }> {
  const profile = await findProfile(ctx);
  return {
    gapDays: profile?.coverageGapDays ?? DEFAULT_COVERAGE_GAP_DAYS,
    staleDays: profile?.staleImportDays ?? DEFAULT_STALE_IMPORT_DAYS,
  };
}

/**
 * The sender as a finalized document stores it (R-RE-03). Throws `COMPANY_INCOMPLETE` with
 * `details.missing` when the company lacks what `COMPANY_REQUIREMENTS` lists for that date.
 */
export async function getIssuerSnapshot(ctx: Ctx, date: string): Promise<IssuerSnapshot> {
  const { missing } = await check(ctx, date);
  const profile = await findProfile(ctx);
  const status = await currentTaxStatus(ctx, date);
  if (missing.length > 0 || !profile || !status) {
    throw new AppError(422, 'COMPANY_INCOMPLETE', 'The company data is incomplete', { missing });
  }
  const bank = await bankDetailOnDocuments(ctx);
  return {
    // `missing` is empty, so these are filled (R-RE-02).
    name: profile.name ?? '',
    nameAddition: profile.nameAddition,
    owner: profile.owner,
    legalForm: profile.legalForm,
    addressLines: [profile.street ?? '', `${profile.zip ?? ''} ${profile.city ?? ''}`.trim()],
    country: profile.country,
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    taxNumber: profile.taxNumber,
    vatId: profile.vatId,
    bank: bank
      ? { bankName: bank.bankName, iban: bank.iban, bic: bank.bic, holder: bank.holder }
      : null,
    logoFileId: profile.logoFileId,
    taxStatus: { periodId: status.id, regime: status.regime, incomeType: status.incomeType },
    smallBusinessNotice:
      status.regime === 'small_business'
        ? ((await getDefaultTemplate(ctx, 'small_business_notice'))?.body ??
          DEFAULT_SMALL_BUSINESS_NOTICE)
        : null,
  };
}

/** The default text of a kind (SET-05); `null` only if the kind has none (not after seeding). */
export async function getTextTemplate(
  ctx: Ctx,
  kind: TextTemplateKind,
): Promise<TextTemplate | null> {
  return getDefaultTemplate(ctx, kind);
}

/** The units in the order of the list (SET-07). */
export async function listUnits(ctx: Ctx): Promise<Unit[]> {
  return (await readUnits(ctx)).items;
}

/** The letterhead settings; the defaults while nothing was saved (SET-06). */
export async function getLayoutSettings(ctx: Ctx): Promise<LayoutSettings> {
  return readLayoutSettings(ctx);
}
