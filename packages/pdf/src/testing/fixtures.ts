// Made-up documents for tests and samples (company "Nordlicht Webstudio", addresses on `.example`).
// Totals are summed here with plain integers so the fixtures stay consistent; the renderer itself
// never calculates anything.
import type { DocumentItem, DocumentLayout, DocumentSnapshot } from '@billjack/contracts';

export const SMALL_BUSINESS_NOTICE = 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.';

export const layout: DocumentLayout = {
  logoPosition: 'left',
  accentColor: '#1f4a5c',
  font: 'source_sans_3',
  footerCompany: true,
  footerContact: true,
  footerBank: true,
  returnAddressLine: true,
  foldMarks: true,
};

export const issuer: DocumentSnapshot['issuer'] = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jonas Petersen',
  legalForm: null,
  addressLines: ['Hafenstraße 12', '24103 Kiel'],
  country: 'DE',
  phone: '+49 431 5550123',
  email: 'hallo@nordlicht.example',
  website: 'www.nordlicht.example',
  taxNumber: '20/123/45678',
  vatId: null,
  bank: {
    bankName: 'Muster-Sparkasse',
    iban: 'DE89370400440532013000',
    bic: 'COBADEFFXXX',
    holder: 'Jonas Petersen',
  },
  logoFileId: null,
  smallBusinessNotice: SMALL_BUSINESS_NOTICE,
};

export function makeItem(position: number, overrides: Partial<DocumentItem> = {}): DocumentItem {
  const item: DocumentItem = {
    position,
    name: `Website-Pflege ${position}`,
    description: null,
    quantityMilli: 3000,
    unit: 'Stunden',
    unitPriceCents: 8500,
    discount: null,
    discountCents: 0,
    taxCode: 'KU19',
    taxRateBp: 0,
    netCents: 25500,
    taxCents: 0,
    grossCents: 25500,
    ...overrides,
  };
  return item;
}

/** Replaces the items and sums the totals (no discounts, no tax). */
export function withItems(document: DocumentSnapshot, items: DocumentItem[]): DocumentSnapshot {
  const total = items.reduce((sum, item) => sum + item.netCents, 0);
  return {
    ...document,
    items,
    subtotalCents: total,
    totalDiscount: null,
    totalDiscountCents: 0,
    netCents: total,
    grossCents: total,
  };
}

export const invoice: DocumentSnapshot = withItems(
  {
    kind: 'invoice',
    number: 'RE-1001',
    correction: null,
    issuer,
    recipient: {
      name: 'Tischlerei Holzwerk GmbH',
      contactPerson: 'Frau Lena Brandt',
      addressLines: ['Werkstattweg 4', '24837 Schleswig'],
      country: 'DE',
      vatId: null,
      number: 'K-1001',
    },
    invoiceDate: '2027-06-14',
    service: { start: '2027-06-01', end: '2027-06-30' },
    dueDate: '2027-06-28',
    paymentTermDays: 14,
    reference: 'Auftrag 2027-17',
    subject: 'Website-Pflege Juni 2027',
    headerText: 'Guten Tag Frau Brandt,\nvielen Dank für den Auftrag. Ich berechne Ihnen:',
    footerText: 'Bitte überweise den Betrag bis zum 28.06.2027 auf das unten genannte Konto.',
    items: [],
    subtotalCents: 0,
    totalDiscount: null,
    totalDiscountCents: 0,
    netCents: 0,
    taxCents: 0,
    grossCents: 0,
    currency: 'EUR',
    taxMode: 'small_business',
    placeOfSupply: 'DE',
    notices: [SMALL_BUSINESS_NOTICE],
  },
  [makeItem(1, { name: 'Website-Pflege', description: 'Updates, Sicherung und Überwachung' })],
);

/** `count` items with different names, quantities and prices. */
export function manyItems(count: number): DocumentItem[] {
  return Array.from({ length: count }, (_, index) => {
    const position = index + 1;
    const quantityMilli = 1000 + ((position * 500) % 4000);
    const unitPriceCents = 4500 + position * 100;
    return makeItem(position, {
      name: `Leistung Nr. ${position}`,
      description: position % 3 === 0 ? 'Mit kurzer Beschreibung\nin zwei Zeilen' : null,
      quantityMilli,
      unitPriceCents,
      netCents: Math.round((quantityMilli * unitPriceCents) / 1000),
      grossCents: Math.round((quantityMilli * unitPriceCents) / 1000),
    });
  });
}

export function invoiceWithItems(count: number): DocumentSnapshot {
  return withItems(invoice, manyItems(count));
}

export const draft: DocumentSnapshot = {
  ...invoice,
  number: null,
  invoiceDate: null,
  dueDate: null,
};

export const foreignInvoice: DocumentSnapshot = {
  ...invoice,
  number: 'RE-1002',
  recipient: {
    name: 'Atelier Lumière SARL',
    contactPerson: null,
    addressLines: ['12 rue des Lilas', '75011 Paris'],
    country: 'FR',
    vatId: 'FR12345678901',
    number: 'K-1002',
  },
  placeOfSupply: 'EU_B2B',
  notices: [
    SMALL_BUSINESS_NOTICE,
    'Nicht im Inland steuerbare Leistung. Steuerschuldnerschaft des Leistungsempfängers.',
  ],
};

export const cancellation: DocumentSnapshot = withItems(
  {
    ...invoice,
    kind: 'correction',
    number: 'ST-1001',
    correction: {
      kind: 'cancellation',
      invoiceNumber: 'RE-1001',
      invoiceDate: '2027-06-14',
      reason: 'Falsche Rechnungsanschrift',
    },
    invoiceDate: '2027-07-02',
    dueDate: null,
    subject: 'Storno zu Website-Pflege Juni 2027',
  },
  [
    makeItem(1, {
      name: 'Website-Pflege',
      quantityMilli: -3000,
      netCents: -25500,
      grossCents: -25500,
    }),
  ],
);

export const specialCharacters = withItems(invoice, [
  makeItem(1, {
    name: 'Größe & Maß – „Zitat“ é ñ ß',
    description: 'Preis in € nach § 19, Ligatur: fi fl – Łukasz Żółć, Čeština',
  }),
]);
