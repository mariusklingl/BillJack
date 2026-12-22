// Invented sample workspace "Nordlicht Webstudio" – the same data the design mock-ups use.
// Every name, address and number here is fictitious. E-mail addresses use `.example`,
// IBANs use the reserved test prefix `DE00`.
import type { SampleWorkspace } from './types.ts';

export const nordlichtWebstudio = {
  workspace: { name: 'Nordlicht Webstudio' },
  members: [
    {
      name: 'Jana Petersen',
      email: 'jana@nordlicht-webstudio.example',
      role: 'owner',
      isInstanceAdmin: true,
    },
    {
      name: 'Tom Berger',
      email: 'tom@nordlicht-webstudio.example',
      role: 'member',
      isInstanceAdmin: false,
    },
  ],
  invitations: [
    {
      email: 'lena@nordlicht-webstudio.example',
      role: 'readonly',
      token: 'jC7A-fdc8qCOVFy6iXZ87gmh6Yt2kO-J5hofLh4LcXo',
    },
  ],
  company: {
    name: 'Nordlicht Webstudio',
    owner: 'Jana Petersen',
    street: 'Musterweg 12',
    zip: '24103',
    city: 'Kiel',
    country: 'DE',
    email: 'jana@nordlicht-webstudio.example',
    taxNumber: '12/345/67890',
    vatId: null,
    defaultPaymentTermDays: 14,
    bank: { bankName: 'Musterbank', iban: 'DE00123456789012345678', holder: 'Jana Petersen' },
    taxStatus: { validFrom: '2024-03-01', regime: 'small_business', incomeType: 'freelance' },
  },
  contacts: [
    {
      number: '1001',
      kind: 'organization',
      roles: ['customer'],
      organizationName: 'Bäckerei Sonnenkorn',
      contactPerson: { salutation: 'Herr', title: null, firstName: 'Tobias', lastName: 'Lenz' },
      formOfAddress: 'formal',
      paymentTermDays: 30,
      addresses: [
        { street: 'Marktgasse 3', zip: '24103', city: 'Kiel', country: 'DE', isBilling: true },
      ],
      channels: [
        { kind: 'email', value: 'rechnung@baeckerei-sonnenkorn.example', isBillingEmail: true },
      ],
      notes:
        'Zahlt zuverlässig; schreibt die Rechnungsnummer uneinheitlich in den Verwendungszweck.',
    },
    {
      number: '1002',
      kind: 'organization',
      roles: ['customer'],
      organizationName: 'Praxis Dr. Albers',
      contactPerson: { salutation: 'Frau', title: 'Dr.', firstName: 'Miriam', lastName: 'Albers' },
      formOfAddress: 'formal',
      paymentTermDays: 7,
      addresses: [
        { street: 'Lindenallee 21', zip: '24105', city: 'Kiel', country: 'DE', isBilling: true },
      ],
      channels: [{ kind: 'email', value: 'praxis@dr-albers.example', isBillingEmail: true }],
      notes: null,
    },
    {
      number: '1003',
      kind: 'organization',
      roles: ['customer'],
      organizationName: 'Tischlerei Holzwerk GmbH',
      contactPerson: { salutation: 'Herr', title: null, firstName: 'Henrik', lastName: 'Madsen' },
      formOfAddress: 'formal',
      paymentTermDays: 14,
      addresses: [
        { street: 'Werftstraße 8', zip: '24143', city: 'Kiel', country: 'DE', isBilling: true },
      ],
      channels: [{ kind: 'email', value: 'buchhaltung@holzwerk.example', isBillingEmail: true }],
      notes: null,
    },
    {
      number: '1004',
      kind: 'organization',
      roles: ['lead'],
      organizationName: 'Yogastudio Atemraum',
      contactPerson: { salutation: 'Frau', title: null, firstName: 'Lea', lastName: 'Brandt' },
      formOfAddress: 'formal',
      paymentTermDays: null,
      addresses: [
        { street: 'Hofweg 5', zip: '24116', city: 'Kiel', country: 'DE', isBilling: true },
      ],
      // Deliberately without e-mail: the designs show the "billing e-mail missing" state.
      channels: [],
      notes: 'Interessentin, noch kein Umsatz.',
    },
    {
      number: null,
      kind: 'organization',
      roles: ['supplier'],
      organizationName: 'Cloudhost AG',
      contactPerson: null,
      formOfAddress: 'formal',
      paymentTermDays: null,
      addresses: [
        { street: 'Serverstraße 5', zip: '10115', city: 'Berlin', country: 'DE', isBilling: true },
      ],
      channels: [{ kind: 'email', value: 'rechnung@cloudhost.example', isBillingEmail: false }],
      notes: 'Hosting, 30,31 € monatlich per Lastschrift.',
    },
    {
      number: null,
      kind: 'organization',
      roles: ['supplier'],
      organizationName: 'Pixelsoft Inc.',
      contactPerson: null,
      formOfAddress: 'formal',
      paymentTermDays: null,
      addresses: [
        {
          street: '400 Example Avenue',
          zip: '78701',
          city: 'Austin, TX',
          country: 'US',
          isBilling: true,
        },
      ],
      channels: [{ kind: 'email', value: 'billing@pixelsoft.example', isBillingEmail: false }],
      notes: 'Software-Abo 11,90 USD monatlich, Kartenzahlung; Leistung aus dem Ausland (§ 13b).',
    },
  ],
  products: [
    {
      number: 'P-0001',
      kind: 'service',
      name: 'Wartung & Hosting Basic',
      description: 'Wartung, Updates und Hosting der Website',
      unit: 'Monat',
      priceCents: 3999,
    },
    {
      number: 'P-0002',
      kind: 'service',
      name: 'Hosting Plan S',
      description: 'Webhosting für kleine Websites',
      unit: 'Halbjahr',
      priceCents: 12000,
    },
    {
      number: 'P-0003',
      kind: 'service',
      name: 'Website-Pflege',
      description: 'Inhaltspflege und Updates',
      unit: 'Std.',
      priceCents: 8500,
    },
    {
      number: 'P-0004',
      kind: 'service',
      name: 'Website-Relaunch',
      description: 'Neugestaltung und Umsetzung der Website',
      unit: 'pauschal',
      priceCents: 207000,
    },
  ],
} as const satisfies SampleWorkspace;
