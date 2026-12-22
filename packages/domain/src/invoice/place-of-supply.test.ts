import { describe, expect, it } from 'vitest';
import { EU_MEMBER_STATES, suggestPlaceOfSupply } from './place-of-supply.ts';

describe('suggestPlaceOfSupply', () => {
  it.each([
    ['Germany, business', { country: 'DE', isBusiness: true, vatId: 'DE123456789' }, 'DE'],
    ['Germany, private', { country: 'DE', isBusiness: false, vatId: null }, 'DE'],
    ['EU, private person', { country: 'DK', isBusiness: false, vatId: null }, 'DE'],
    ['EU business with VAT ID', { country: 'DK', isBusiness: true, vatId: 'DK12345678' }, 'EU_B2B'],
    ['EU business without VAT ID', { country: 'AT', isBusiness: true, vatId: null }, 'DE'],
    ['third country, business', { country: 'CH', isBusiness: true, vatId: null }, 'NON_EU_B2B'],
    ['third country, private', { country: 'US', isBusiness: false, vatId: null }, 'DE'],
    ['no country', { country: null, isBusiness: true, vatId: 'DK12345678' }, 'DE'],
  ] as const)('R-KU-10: %s', (_name, contact, expected) => {
    expect(suggestPlaceOfSupply(contact)).toBe(expected);
  });

  it('knows the 27 member states with ISO codes', () => {
    expect(EU_MEMBER_STATES).toHaveLength(27);
    expect(EU_MEMBER_STATES).toContain('GR');
    expect(EU_MEMBER_STATES).not.toContain('GB');
  });
});
