import { describe, expect, it } from 'vitest';
import { missingCompanyRequirements, type CompanyRequirementInput } from './requirements.ts';

const complete: CompanyRequirementInput = {
  name: 'Nordlicht Webstudio',
  street: 'Beispielweg 1',
  zip: '24103',
  city: 'Kiel',
  taxNumber: '12/345/67890',
  vatId: null,
};

describe('missingCompanyRequirements', () => {
  it('R-RE-02: is empty for a complete company with a tax status', () => {
    expect(missingCompanyRequirements(complete, true)).toEqual([]);
  });

  it('R-RE-02: names the missing name', () => {
    expect(missingCompanyRequirements({ ...complete, name: null }, true)).toEqual(['name']);
    expect(missingCompanyRequirements({ ...complete, name: '   ' }, true)).toEqual(['name']);
  });

  it.each(['street', 'zip', 'city'] as const)('R-RE-02: a missing %s means the address', (key) => {
    expect(missingCompanyRequirements({ ...complete, [key]: null }, true)).toEqual(['address']);
  });

  it('R-RE-02: a tax number or a VAT id is enough, neither is not', () => {
    expect(
      missingCompanyRequirements({ ...complete, taxNumber: null, vatId: 'DE123456789' }, true),
    ).toEqual([]);
    expect(missingCompanyRequirements({ ...complete, taxNumber: null }, true)).toEqual(['tax_id']);
  });

  it('R-KU-12: a missing tax status is its own finding', () => {
    expect(missingCompanyRequirements(complete, false)).toEqual(['tax_status']);
  });

  it('R-RE-02: lists every gap on its own, in the order of the contract', () => {
    const empty: CompanyRequirementInput = {
      name: null,
      street: null,
      zip: null,
      city: null,
      taxNumber: null,
      vatId: null,
    };
    expect(missingCompanyRequirements(empty, false)).toEqual([
      'name',
      'address',
      'tax_id',
      'tax_status',
    ]);
  });
});
