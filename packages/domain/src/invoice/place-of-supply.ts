// Where a service is taxable (R-KU-10, § 3a UStG): the suggestion from the contact.
import type { PlaceOfSupply } from '@billjack/contracts';

/** Member states of the European Union, ISO 3166-1 alpha-2 (Greece is `GR`, not `EL`). */
export const EU_MEMBER_STATES = [
  'AT',
  'BE',
  'BG',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GR',
  'HR',
  'HU',
  'IE',
  'IT',
  'LT',
  'LU',
  'LV',
  'MT',
  'NL',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
] as const;

const EU: ReadonlySet<string> = new Set(EU_MEMBER_STATES);

export const isEuMemberState = (country: string): boolean => EU.has(country);

/** A member state other than Germany. */
export const isEuAbroad = (country: string): boolean => country !== 'DE' && EU.has(country);

const filled = (value: string | null): boolean => value !== null && value.trim() !== '';

/**
 * Germany or a private person → `DE` (taxable here, counts towards the turnover). A business in
 * another member state with a VAT ID → `EU_B2B`; a business outside the EU → `NON_EU_B2B`.
 * Anything else (no country, EU business without VAT ID) → `DE`; the person can still choose.
 */
export function suggestPlaceOfSupply(contact: {
  readonly country: string | null;
  readonly isBusiness: boolean;
  readonly vatId: string | null;
}): PlaceOfSupply {
  const { country } = contact;
  if (country === null || country === 'DE' || !contact.isBusiness) return 'DE';
  if (isEuMemberState(country)) return filled(contact.vatId) ? 'EU_B2B' : 'DE';
  return 'NON_EU_B2B';
}
