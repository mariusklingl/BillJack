import { describe, expect, it } from 'vitest';
import { billingAddressLines, type AddressParts } from './address.ts';

const address = (overrides: Partial<AddressParts> = {}): AddressParts => ({
  street: 'Kornweg 12',
  addressAddition: null,
  zip: '24103',
  city: 'Kiel',
  country: 'DE',
  isBilling: false,
  ...overrides,
});

describe('billingAddressLines', () => {
  it('writes street, addition and "zip city"', () => {
    expect(billingAddressLines([address({ addressAddition: 'Hinterhaus' })])).toEqual([
      'Kornweg 12',
      'Hinterhaus',
      '24103 Kiel',
    ]);
  });

  it('prefers the billing address and falls back to the first one', () => {
    const other = address({ street: 'Hafenstraße 3', city: 'Flensburg', zip: '24937' });
    expect(billingAddressLines([address(), { ...other, isBilling: true }])).toEqual([
      'Hafenstraße 3',
      '24937 Flensburg',
    ]);
    expect(billingAddressLines([address(), other])[0]).toBe('Kornweg 12');
  });

  it('is empty without an address', () => {
    expect(billingAddressLines([])).toEqual([]);
  });
});
