// Invented example documents for the gallery and the tests of the sheet (billjack.example).
import {
  DEFAULT_LAYOUT_SETTINGS,
  type DocumentItem,
  type DocumentLayout,
  type DocumentSnapshot,
} from '@billjack/contracts';

export const SAMPLE_LAYOUT: DocumentLayout = { ...DEFAULT_LAYOUT_SETTINGS };

/** An item with the defaults of a small-business line (no tax). */
export const sampleItem = (
  position: number,
  fields: Partial<DocumentItem> & Pick<DocumentItem, 'name' | 'quantityMilli' | 'unitPriceCents'>,
  netCents: number,
): DocumentItem => ({
  position,
  description: null,
  unit: null,
  discount: null,
  discountCents: 0,
  taxCode: 'KU19',
  taxRateBp: 0,
  taxCents: 0,
  netCents,
  grossCents: netCents,
  ...fields,
});

export const SAMPLE_DOCUMENT: DocumentSnapshot = {
  kind: 'invoice',
  number: 'RE-2044',
  correction: null,
  issuer: {
    name: 'Nordlicht Webstudio',
    nameAddition: 'Webdesign und Beratung',
    owner: 'Jana Petersen',
    legalForm: null,
    addressLines: ['Beispielweg 1', '24103 Kiel'],
    country: 'DE',
    phone: '0431 555 01 00',
    email: 'hallo@billjack.example',
    website: null,
    taxNumber: '12/345/67890',
    vatId: null,
    bank: {
      bankName: 'Musterbank',
      iban: 'DE89370400440532013000',
      bic: null,
      holder: 'Jana Petersen',
    },
    logoFileId: null,
    smallBusinessNotice: 'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).',
  },
  recipient: {
    name: 'Musterfirma GmbH',
    contactPerson: 'Frau Beispiel',
    addressLines: ['Beispielstraße 5', '12345 Beispielstadt'],
    country: 'DE',
    vatId: null,
    number: 'K-0042',
  },
  invoiceDate: '2027-06-07',
  service: { start: '2027-05-01', end: '2027-05-31' },
  dueDate: '2027-06-21',
  paymentTermDays: 14,
  reference: 'Auftrag 4711',
  subject: 'Webdesign Mai 2027',
  headerText: 'Guten Tag Frau Beispiel,\nvielen Dank für Ihren Auftrag. Ich berechne Ihnen:',
  footerText: 'Bitte überweisen Sie den Betrag bis zum 21.06.2027.',
  items: [
    sampleItem(
      1,
      {
        name: 'Konzeption und Webdesign',
        description: 'Startseite und Unterseiten',
        quantityMilli: 12_000,
        unit: 'Std.',
        unitPriceCents: 9000,
      },
      108_000,
    ),
    sampleItem(
      2,
      { name: 'Hosting', quantityMilli: 12_000, unit: 'Monat', unitPriceCents: 1500 },
      18_000,
    ),
  ],
  subtotalCents: 126_000,
  totalDiscount: null,
  totalDiscountCents: 0,
  netCents: 126_000,
  taxCents: 0,
  grossCents: 126_000,
  currency: 'EUR',
  taxMode: 'small_business',
  placeOfSupply: 'DE',
  notices: ['Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).'],
};
