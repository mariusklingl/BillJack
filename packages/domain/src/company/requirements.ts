// What a document needs from the company before it can be finalized (R-RE-02, R-KU-12).
import type { CompanyRequirement } from '@billjack/contracts';

export interface CompanyRequirementInput {
  readonly name: string | null;
  readonly street: string | null;
  readonly zip: string | null;
  readonly city: string | null;
  readonly taxNumber: string | null;
  readonly vatId: string | null;
}

const filled = (value: string | null): boolean => value !== null && value.trim().length > 0;

/**
 * Names every missing requirement on its own, in the order of `COMPANY_REQUIREMENTS`:
 * `name`, `address` (street, zip and city), `tax_id` (tax number or VAT id) and `tax_status`
 * (an entry that applies today, R-KU-12). Empty when the company is complete.
 */
export function missingCompanyRequirements(
  profile: CompanyRequirementInput,
  hasTaxStatus: boolean,
): CompanyRequirement[] {
  const missing: CompanyRequirement[] = [];
  if (!filled(profile.name)) missing.push('name');
  if (!filled(profile.street) || !filled(profile.zip) || !filled(profile.city)) {
    missing.push('address');
  }
  if (!filled(profile.taxNumber) && !filled(profile.vatId)) missing.push('tax_id');
  if (!hasTaxStatus) missing.push('tax_status');
  return missing;
}
