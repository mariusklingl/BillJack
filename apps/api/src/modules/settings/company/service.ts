// Company profile (SET-01, SET-07), logo and bank details (SET-03). Every change writes the
// change log, emits one event and thereby one audit entry, all in the caller's transaction.
import {
  DEFAULT_COVERAGE_GAP_DAYS,
  DEFAULT_STALE_IMPORT_DAYS,
  DEFAULT_WRITEOFF_LIMIT_CENTS,
  LOGO_MIME_TYPES,
  MAX_LOGO_BYTES,
  MAX_LOGO_PIXELS,
  MAX_LOGO_SIDE_PX,
  settingsEvents,
  type CompanyBankDetail,
  type CompanyProfile,
  type updateCompanyProfileRequestSchema,
} from '@billjack/contracts';
import { imageSize, missingCompanyRequirements } from '@billjack/domain';
import type { z } from 'zod';
import { AppError, files, notFound, type Ctx } from '../../../kernel/index.ts';
import { auditDiff, recordChanges, type FieldChange } from '../changes/record.ts';
import { currentTaxStatus } from '../tax-status/service.ts';
import {
  clearShowOnDocuments,
  deleteBankDetail,
  findBankDetail,
  findFileRef,
  findProfile,
  insertBankDetail,
  listBankDetails,
  saveLogo,
  saveProfile,
  findUnitLabel,
  updateBankDetail,
  type BankDetailRow,
  type BankDetailValues,
  type ProfileRow,
  type ProfileValues,
} from './repo.ts';

type ProfileInput = z.output<typeof updateCompanyProfileRequestSchema>;

const EMPTY_PROFILE: ProfileValues = {
  name: null,
  nameAddition: null,
  owner: null,
  legalForm: null,
  street: null,
  zip: null,
  city: null,
  country: 'DE',
  phone: null,
  email: null,
  website: null,
  taxNumber: null,
  vatId: null,
  defaultPaymentTermDays: 14,
  defaultUnitId: null,
  ownPrivateIbans: [],
  writeoffLimitCents: DEFAULT_WRITEOFF_LIMIT_CENTS,
  coverageGapDays: DEFAULT_COVERAGE_GAP_DAYS,
  staleImportDays: DEFAULT_STALE_IMPORT_DAYS,
};

/** A private IBAN is never written in full to the log – only its last four characters. */
export function maskIban(iban: string): string {
  return `…${iban.slice(-4)}`;
}

const maskedList = (ibans: readonly string[]): string | null =>
  ibans.length === 0 ? null : ibans.map(maskIban).join(', ');

const text = (value: string | number | null): string | null =>
  value === null ? null : String(value);

/** The log shows the default unit by its label: an id tells the reader nothing. */
type UnitLabels = { readonly before: string | null; readonly after: string | null };

function profileChanges(
  before: ProfileValues,
  after: ProfileValues,
  unit: UnitLabels,
): FieldChange[] {
  const plain = [
    'name',
    'nameAddition',
    'owner',
    'legalForm',
    'street',
    'zip',
    'city',
    'country',
    'phone',
    'email',
    'website',
    'taxNumber',
    'vatId',
    'defaultPaymentTermDays',
    'writeoffLimitCents',
    'coverageGapDays',
    'staleImportDays',
  ] as const;
  const changes: FieldChange[] = plain.map((field) => ({
    field,
    oldValue: text(before[field]),
    newValue: text(after[field]),
  }));
  changes.push({ field: 'defaultUnitId', oldValue: unit.before, newValue: unit.after });
  changes.push({
    field: 'ownPrivateIbans',
    oldValue: maskedList(before.ownPrivateIbans),
    newValue: maskedList(after.ownPrivateIbans),
  });
  return changes;
}

function valuesOf(row: ProfileRow | null): ProfileValues {
  if (!row) return EMPTY_PROFILE;
  return {
    name: row.name,
    nameAddition: row.nameAddition,
    owner: row.owner,
    legalForm: row.legalForm,
    street: row.street,
    zip: row.zip,
    city: row.city,
    country: row.country,
    phone: row.phone,
    email: row.email,
    website: row.website,
    taxNumber: row.taxNumber,
    vatId: row.vatId,
    defaultPaymentTermDays: row.defaultPaymentTermDays,
    defaultUnitId: row.defaultUnitId,
    ownPrivateIbans: row.ownPrivateIbans,
    writeoffLimitCents: row.writeoffLimitCents,
    coverageGapDays: row.coverageGapDays,
    staleImportDays: row.staleImportDays,
  };
}

/** What a document still needs (R-RE-02, R-KU-12). */
export async function checkCompanyComplete(
  ctx: Ctx,
  date: string = ctx.clock.today(),
): Promise<{ complete: boolean; missing: CompanyProfile['missing'] }> {
  const profile = valuesOf(await findProfile(ctx));
  const status = await currentTaxStatus(ctx, date);
  const missing = missingCompanyRequirements(profile, status !== null);
  return { complete: missing.length === 0, missing };
}

export async function getCompanyProfile(ctx: Ctx): Promise<CompanyProfile> {
  const row = await findProfile(ctx);
  const values = valuesOf(row);
  const { missing } = await checkCompanyComplete(ctx);
  const logo = row?.logoFileId ? await findFileRef(ctx, row.logoFileId) : null;
  return {
    name: values.name,
    nameAddition: values.nameAddition,
    owner: values.owner,
    legalForm: values.legalForm,
    street: values.street,
    zip: values.zip,
    city: values.city,
    country: values.country,
    phone: values.phone,
    email: values.email,
    website: values.website,
    taxNumber: values.taxNumber,
    vatId: values.vatId,
    defaultPaymentTermDays: values.defaultPaymentTermDays,
    defaultUnitId: values.defaultUnitId,
    writeoffLimitCents: values.writeoffLimitCents,
    coverageGapDays: values.coverageGapDays,
    staleImportDays: values.staleImportDays,
    logo,
    // Private accounts are for the people who manage the settings.
    ...(ctx.can('manage') ? { ownPrivateIbans: values.ownPrivateIbans } : {}),
    missing,
    updatedAt: row ? row.updatedAt.toISOString() : null,
  };
}

export async function updateCompanyProfile(ctx: Ctx, input: ProfileInput): Promise<CompanyProfile> {
  const row = await findProfile(ctx);
  const before = valuesOf(row);
  const after: ProfileValues = { ...input };
  const unit: UnitLabels = {
    before: before.defaultUnitId === null ? null : await findUnitLabel(ctx, before.defaultUnitId),
    after: after.defaultUnitId === null ? null : await findUnitLabel(ctx, after.defaultUnitId),
  };
  if (after.defaultUnitId !== null && unit.after === null) {
    throw new AppError(400, 'VALIDATION_FAILED', 'Invalid input', {
      issues: [{ path: 'defaultUnitId', message: 'Unknown unit' }],
    });
  }
  const changes = profileChanges(before, after, unit);
  await saveProfile(ctx, after);
  const fields = await recordChanges(ctx, 'company', changes);
  if (fields.length > 0) {
    await ctx.emit(
      settingsEvents.CompanyProfileUpdated,
      { fields },
      {
        entity: { type: 'company_profile', id: ctx.workspaceId },
        summary: 'Unternehmensdaten geändert',
        diff: auditDiff(changes),
      },
    );
  }
  return getCompanyProfile(ctx);
}

export interface LogoUpload {
  readonly bytes: Uint8Array;
  readonly originalName: string;
}

export async function setCompanyLogo(ctx: Ctx, upload: LogoUpload): Promise<CompanyProfile> {
  if (upload.bytes.length > MAX_LOGO_BYTES) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'File too large', { maxBytes: MAX_LOGO_BYTES });
  }
  // A few kilobytes can unpack to gigabytes of pixels when a PDF is rendered. The header says
  // how large the picture is; one that is not PNG or JPEG is refused by the file store below.
  const size = imageSize(upload.bytes);
  if (
    size !== null &&
    (size.width > MAX_LOGO_SIDE_PX ||
      size.height > MAX_LOGO_SIDE_PX ||
      size.width * size.height > MAX_LOGO_PIXELS)
  ) {
    throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'The picture has too many pixels', {
      maxSidePx: MAX_LOGO_SIDE_PX,
      maxPixels: MAX_LOGO_PIXELS,
    });
  }
  const before = await currentLogoName(ctx);
  const stored = await files.store(ctx, {
    bytes: upload.bytes,
    originalName: upload.originalName,
    allowedMimeTypes: LOGO_MIME_TYPES,
  });
  await saveLogo(ctx, stored.id);
  await announceLogoChange(ctx, before, stored.name);
  return getCompanyProfile(ctx);
}

export async function removeCompanyLogo(ctx: Ctx): Promise<CompanyProfile> {
  const before = await currentLogoName(ctx);
  if (before !== null) {
    // The stored file stays (🔒); only the reference is removed.
    await saveLogo(ctx, null);
    await announceLogoChange(ctx, before, null);
  }
  return getCompanyProfile(ctx);
}

async function currentLogoName(ctx: Ctx): Promise<string | null> {
  const row = await findProfile(ctx);
  if (!row?.logoFileId) return null;
  return (await findFileRef(ctx, row.logoFileId))?.name ?? null;
}

async function announceLogoChange(
  ctx: Ctx,
  oldValue: string | null,
  newValue: string | null,
): Promise<void> {
  const changes: FieldChange[] = [{ field: 'logo', oldValue, newValue }];
  const fields = await recordChanges(ctx, 'company', changes);
  if (fields.length === 0) return;
  await ctx.emit(
    settingsEvents.CompanyProfileUpdated,
    { fields },
    {
      entity: { type: 'company_profile', id: ctx.workspaceId },
      summary: newValue === null ? 'Logo entfernt' : 'Logo geändert',
    },
  );
}

/** The logo file for the download route; `null` when none is set. */
export async function readCompanyLogo(ctx: Ctx) {
  const row = await findProfile(ctx);
  if (!row?.logoFileId) throw notFound('Logo');
  return files.read(ctx, row.logoFileId);
}

// ── bank details ───────────────────────────────────────────────────────────────────────

const toBankDetail = (row: BankDetailRow): CompanyBankDetail => ({
  id: row.id,
  bankName: row.bankName,
  iban: row.iban,
  bic: row.bic,
  holder: row.holder,
  showOnDocuments: row.showOnDocuments,
});

export async function getBankDetails(ctx: Ctx): Promise<{ items: CompanyBankDetail[] }> {
  return { items: (await listBankDetails(ctx)).map(toBankDetail) };
}

const yesNo = (value: boolean): string => (value ? 'Ja' : 'Nein');

/** Field keys are prefixed with the bank name, so entries of two accounts stay apart. */
function bankChanges(
  name: string,
  before: BankDetailValues | null,
  after: BankDetailValues | null,
): FieldChange[] {
  const read = (values: BankDetailValues | null, key: keyof BankDetailValues): string | null => {
    if (!values) return null;
    const value = values[key];
    return typeof value === 'boolean' ? yesNo(value) : value;
  };
  const keys = ['bankName', 'iban', 'bic', 'holder', 'showOnDocuments'] as const;
  return keys.map((key) => ({
    field: `${name}:${key}`,
    oldValue: read(before, key),
    newValue: read(after, key),
  }));
}

async function announceBankChange(
  ctx: Ctx,
  id: string,
  change: 'created' | 'updated' | 'deleted',
  changes: FieldChange[],
  summary: string,
): Promise<void> {
  const fields = await recordChanges(ctx, 'bank_details', changes);
  if (fields.length === 0) return;
  await ctx.emit(
    settingsEvents.CompanyBankDetailsChanged,
    { bankDetailId: id, change },
    { entity: { type: 'company_bank_detail', id }, summary },
  );
}

/** The account that had the mark loses it – and that is a change of its own, so it is logged. */
async function releaseDocumentMark(ctx: Ctx, exceptId: string | null): Promise<void> {
  for (const released of await clearShowOnDocuments(ctx, exceptId)) {
    const before: BankDetailValues = { ...released, showOnDocuments: true };
    const after: BankDetailValues = { ...released, showOnDocuments: false };
    await announceBankChange(
      ctx,
      released.id,
      'updated',
      bankChanges(released.bankName, before, after),
      `Bankverbindung ${released.bankName} geändert`,
    );
  }
}

export async function createBankDetail(
  ctx: Ctx,
  input: BankDetailValues,
): Promise<CompanyBankDetail> {
  if (input.showOnDocuments) await releaseDocumentMark(ctx, null);
  const row = await insertBankDetail(ctx, input);
  await announceBankChange(
    ctx,
    row.id,
    'created',
    bankChanges(input.bankName, null, input),
    `Bankverbindung ${input.bankName} angelegt`,
  );
  return toBankDetail(row);
}

export async function changeBankDetail(
  ctx: Ctx,
  id: string,
  input: BankDetailValues,
): Promise<CompanyBankDetail> {
  const current = await findBankDetail(ctx, id);
  if (!current) throw notFound('Bank detail');
  if (input.showOnDocuments) await releaseDocumentMark(ctx, id);
  await updateBankDetail(ctx, id, input);
  await announceBankChange(
    ctx,
    id,
    'updated',
    bankChanges(current.bankName, current, input),
    `Bankverbindung ${input.bankName} geändert`,
  );
  const updated = await findBankDetail(ctx, id);
  if (!updated) throw notFound('Bank detail');
  return toBankDetail(updated);
}

export async function removeBankDetail(ctx: Ctx, id: string): Promise<void> {
  const current = await findBankDetail(ctx, id);
  if (!current) throw notFound('Bank detail');
  await deleteBankDetail(ctx, id);
  await announceBankChange(
    ctx,
    id,
    'deleted',
    bankChanges(current.bankName, current, null),
    `Bankverbindung ${current.bankName} gelöscht`,
  );
}

/** For `public.ts`: the account printed on documents, if there is one. */
export async function bankDetailOnDocuments(ctx: Ctx): Promise<CompanyBankDetail | null> {
  const row = (await listBankDetails(ctx)).find((item) => item.showOnDocuments);
  return row ? toBankDetail(row) : null;
}
