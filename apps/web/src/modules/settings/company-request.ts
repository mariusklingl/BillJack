// The request that saves the company profile with one field changed (the company page sends
// the whole profile; other pages of the settings change a single field of it).
import type { CompanyProfile, updateCompanyProfileRequestSchema } from '@billjack/contracts';
import type { z } from 'zod';

type CompanyRequest = z.output<typeof updateCompanyProfileRequestSchema>;

export function companyRequestFrom(
  profile: CompanyProfile,
  defaultUnitId: string | null,
): CompanyRequest {
  return {
    name: profile.name,
    nameAddition: profile.nameAddition,
    owner: profile.owner,
    legalForm: profile.legalForm,
    street: profile.street,
    zip: profile.zip,
    city: profile.city,
    country: profile.country,
    phone: profile.phone,
    email: profile.email,
    website: profile.website,
    taxNumber: profile.taxNumber,
    vatId: profile.vatId,
    defaultPaymentTermDays: profile.defaultPaymentTermDays,
    defaultUnitId,
    writeoffLimitCents: profile.writeoffLimitCents,
    coverageGapDays: profile.coverageGapDays,
    staleImportDays: profile.staleImportDays,
    ownPrivateIbans: profile.ownPrivateIbans ?? [],
  };
}
