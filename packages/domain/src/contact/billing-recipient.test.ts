import { describe, expect, it } from 'vitest';
import { buildBillingRecipient, type RecipientSource } from './billing-recipient.ts';

const ORG_ID = '0190a000-0000-7000-8000-000000000001';
const PERSON_ID = '0190a000-0000-7000-8000-000000000002';

const organization = (overrides: Partial<RecipientSource> = {}): RecipientSource => ({
  id: ORG_ID,
  number: '454',
  kind: 'organization',
  salutation: null,
  title: null,
  firstName: null,
  lastName: null,
  organizationName: 'Bäckerei Sonnenkorn',
  formOfAddress: 'formal',
  paymentTermDays: 30,
  isBusiness: true,
  vatId: 'DE123456789',
  addresses: [
    {
      street: 'Kornweg 12',
      addressAddition: null,
      zip: '24103',
      city: 'Kiel',
      country: 'DE',
      isBilling: true,
    },
  ],
  channels: [
    { kind: 'email', value: 'buchhaltung@sonnenkorn.billjack.example', isBillingEmail: true },
  ],
  ...overrides,
});

const person = (overrides: Partial<RecipientSource> = {}): RecipientSource => ({
  id: PERSON_ID,
  number: null,
  kind: 'person',
  salutation: 'mr',
  title: null,
  firstName: 'Tobias',
  lastName: 'Lenz',
  organizationName: null,
  formOfAddress: 'formal',
  paymentTermDays: null,
  isBusiness: false,
  vatId: null,
  addresses: [],
  channels: [],
  ...overrides,
});

describe('buildBillingRecipient', () => {
  it('uses the name of an organization and has no contact person', () => {
    const recipient = buildBillingRecipient(organization(), null);
    expect(recipient).toMatchObject({
      contactId: ORG_ID,
      number: '454',
      name: 'Bäckerei Sonnenkorn',
      contactPerson: null,
      addressLines: ['Kornweg 12', '24103 Kiel'],
      country: 'DE',
      isBusiness: true,
      vatId: 'DE123456789',
      email: 'buchhaltung@sonnenkorn.billjack.example',
      greeting: 'Guten Tag',
      paymentTermDays: 30,
    });
  });

  it('addresses the organization and names the person of an organization as contact person', () => {
    const recipient = buildBillingRecipient(person(), organization());
    expect(recipient).toMatchObject({
      contactId: PERSON_ID,
      number: '454',
      name: 'Bäckerei Sonnenkorn',
      contactPerson: 'Tobias Lenz',
      greeting: 'Guten Tag Herr Lenz',
    });
  });

  it('takes address and billing e-mail of the person first, then of the organization', () => {
    const own = person({
      addresses: [
        {
          street: 'Deichweg 5',
          addressAddition: null,
          zip: '25980',
          city: 'Sylt',
          country: 'DE',
          isBilling: true,
        },
      ],
      channels: [{ kind: 'email', value: 'tobias@billjack.example', isBillingEmail: true }],
    });
    const withOwn = buildBillingRecipient(own, organization());
    expect(withOwn.addressLines).toEqual(['Deichweg 5', '25980 Sylt']);
    expect(withOwn.email).toBe('tobias@billjack.example');

    const withoutOwn = buildBillingRecipient(person(), organization());
    expect(withoutOwn.addressLines).toEqual(['Kornweg 12', '24103 Kiel']);
    expect(withoutOwn.email).toBe('buchhaltung@sonnenkorn.billjack.example');
  });

  it('takes the payment term of the person, else of the organization, else null', () => {
    expect(
      buildBillingRecipient(person({ paymentTermDays: 7 }), organization()).paymentTermDays,
    ).toBe(7);
    expect(buildBillingRecipient(person(), organization()).paymentTermDays).toBe(30);
    expect(
      buildBillingRecipient(person(), organization({ paymentTermDays: null })).paymentTermDays,
    ).toBeNull();
  });

  it('uses the person as the recipient when there is no organization', () => {
    const recipient = buildBillingRecipient(person(), null);
    expect(recipient).toMatchObject({
      name: 'Tobias Lenz',
      contactPerson: null,
      addressLines: [],
      country: null,
      email: null,
      paymentTermDays: null,
    });
  });

  it('greets informally with the first name', () => {
    const recipient = buildBillingRecipient(
      person({ formOfAddress: 'informal', firstName: 'Mira', salutation: 'ms' }),
      null,
    );
    expect(recipient.greeting).toBe('Hallo Mira');
    expect(recipient.formOfAddress).toBe('informal');
  });
});
