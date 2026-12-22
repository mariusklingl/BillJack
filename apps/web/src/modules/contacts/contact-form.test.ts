import { describe, expect, it } from 'vitest';
import {
  contactFormSchema,
  defaultValues,
  emptyAddress,
  emptyChannel,
  toRequest,
} from './contact-form.ts';
import { lenz, sonnenkorn } from './contacts-test-kit.tsx';
import { readListSearch, writeListSearch } from './search-params.ts';

describe('contact form', () => {
  it('keeps an edited contact unchanged on the way through the form', () => {
    for (const contact of [sonnenkorn, lenz]) {
      const request = toRequest(defaultValues(contact), 'update');
      expect(request).toMatchObject({
        kind: contact.kind,
        roles: contact.roles,
        number: contact.number,
        paymentTermDays: contact.paymentTermDays,
        customFields: contact.customFields,
        parentOrganizationId: contact.parentOrganization?.id ?? null,
        addresses: contact.addresses.map(({ id: _id, ...rest }) => rest),
        bankAccounts: contact.bankAccounts.map(({ id: _id, ...rest }) => rest),
      });
    }
  });

  it('drops empty rows and leaves the number out on create, but clears it on update', () => {
    const values = defaultValues(undefined, 'Segelschule Förde');
    expect(contactFormSchema.safeParse(values).success).toBe(true);
    const create = toRequest(values, 'create');
    expect(create).not.toHaveProperty('number');
    expect(create).toMatchObject({ addresses: [], channels: [], bankAccounts: [] });
    expect(toRequest(values, 'update')).toHaveProperty('number', null);
  });

  it('sends only the fields of the chosen kind', () => {
    const person = {
      ...defaultValues(undefined),
      kind: 'person' as const,
      lastName: 'Lenz',
      organizationName: 'Bleibt im Formular',
    };
    expect(toRequest(person, 'create')).toMatchObject({
      organizationName: null,
      lastName: 'Lenz',
    });
    const organization = {
      ...defaultValues(undefined, 'Sonnenkorn'),
      lastName: 'Bleibt im Formular',
      parentOrganizationId: 'x',
    };
    expect(toRequest(organization, 'create')).toMatchObject({
      lastName: null,
      parentOrganizationId: null,
    });
  });

  it('marks at most one billing e-mail and only for an e-mail address', () => {
    const values = {
      ...defaultValues(undefined, 'Sonnenkorn'),
      channels: [
        { ...emptyChannel('email'), value: 'a@billjack.example', isBillingEmail: true },
        { ...emptyChannel('email'), value: 'b@billjack.example', isBillingEmail: true },
        { ...emptyChannel('phone'), value: '0431 555 01 23', isBillingEmail: true },
      ],
    };
    const { channels } = toRequest(values, 'create');
    expect(channels.map((channel) => channel.isBillingEmail)).toEqual([true, false, false]);
  });

  it('refuses a half-filled address, a bad e-mail and a bad term', () => {
    const issues = contactFormSchema.safeParse({
      ...defaultValues(undefined, 'Sonnenkorn'),
      addresses: [{ ...emptyAddress(true), street: 'Marktgasse 3' }],
      channels: [{ ...emptyChannel('email'), value: 'kein-mail' }],
      paymentTermDays: '4,5',
    });
    expect(issues.success).toBe(false);
    const paths = issues.error?.issues.map((issue) => issue.path.join('.')) ?? [];
    expect(paths).toEqual(
      expect.arrayContaining([
        'addresses.0.zip',
        'addresses.0.city',
        'channels.0.value',
        'paymentTermDays',
      ]),
    );
  });
});

describe('list search in the address', () => {
  it('reads leniently and writes only what differs from the default', () => {
    expect(readListSearch({ tab: 'nonsense', sort: 'oops', q: 5 })).toEqual({
      tab: 'all',
      q: '',
      sort: 'name',
      archived: false,
    });
    expect(writeListSearch(readListSearch({}))).toEqual({});
    expect(writeListSearch(readListSearch({ tab: 'supplier', q: 'korn', sort: '-name' }))).toEqual({
      tab: 'supplier',
      q: 'korn',
      sort: '-name',
    });
  });
});
