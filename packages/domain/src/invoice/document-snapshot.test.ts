import {
  documentSnapshotSchema,
  PLACE_OF_SUPPLY_NOTICES,
  type DocumentIssuer,
} from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import {
  DRAFT_NUMBER_TEXT,
  buildDocumentSnapshot,
  type DocumentContent,
} from './document-snapshot.ts';

const NOTICE = 'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).';

const issuer: DocumentIssuer = {
  name: 'Nordlicht Webstudio',
  nameAddition: 'Webdesign · Pflege · Hosting',
  owner: 'Jana Petersen',
  legalForm: null,
  addressLines: ['Musterweg 12', '24103 Kiel'],
  country: 'DE',
  phone: null,
  email: 'hallo@nordlicht.example',
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  bank: null,
  logoFileId: null,
  smallBusinessNotice: NOTICE,
};

/** The example of the design (SCR-21), with invented names. */
const example: DocumentContent = {
  recipient: {
    name: 'Tischlerei Holzwerk GmbH',
    contactPerson: 'Henrik Madsen',
    addressLines: ['Werftstraße 8', '24143 Kiel'],
    country: 'DE',
    vatId: null,
    number: '1003',
  },
  placeOfSupply: 'DE',
  invoiceDate: '2027-06-14',
  serviceDate: null,
  servicePeriodStart: '2027-06-01',
  servicePeriodEnd: '2027-06-30',
  paymentTermDays: 14,
  reference: 'B-77',
  subject: 'Website-Pflege Juni 2027',
  headerText:
    '{{contact.greeting}},\nvielen Dank für Ihren Auftrag. Leistungszeitraum: {{document.service_period}}.',
  footerText:
    'Bitte überweisen Sie {{document.total}} bis zum {{invoice.due_date}} ({{invoice.payment_term_days}} Tage) unter Angabe von {{document.number}}.\n{{company.owner}}',
  items: [
    {
      productId: null,
      name: 'Website-Pflege',
      description: 'Inhaltspflege und Updates im Juni',
      quantityMilli: 3000,
      unit: 'Std.',
      unitPriceCents: 8500,
      discount: { type: 'percent', basisPoints: 1000 },
    },
    {
      productId: null,
      name: 'Wartung & Hosting Basic',
      description: null,
      quantityMilli: 1000,
      unit: 'Monat',
      unitPriceCents: 3999,
      discount: null,
    },
    {
      productId: null,
      name: 'Schulung',
      description: null,
      quantityMilli: 1500,
      unit: 'Std.',
      unitPriceCents: 7000,
      discount: { type: 'amount', cents: 500 },
    },
  ],
  totalDiscount: { type: 'amount', cents: 999 },
};

describe('buildDocumentSnapshot', () => {
  it('the example: sums and resolved texts as expected', () => {
    const document = buildDocumentSnapshot({
      number: 'RE-2048',
      content: example,
      issuer,
      taxMode: 'small_business',
      greeting: 'Guten Tag Herr Madsen',
    });
    expect(documentSnapshotSchema.parse(document)).toEqual(document);
    // 255,00 − 25,50 = 229,50 · 39,99 · 105,00 − 5,00 = 100,00 → 369,49 − 9,99 = 359,50
    expect(document.items.map((item) => [item.discountCents, item.grossCents])).toEqual([
      [2550, 22950],
      [0, 3999],
      [500, 10000],
    ]);
    expect(document).toMatchObject({
      subtotalCents: 36949,
      totalDiscountCents: 999,
      netCents: 35950,
      taxCents: 0,
      grossCents: 35950,
      dueDate: '2027-06-28',
      service: { start: '2027-06-01', end: '2027-06-30' },
      subject: 'Website-Pflege Juni 2027',
      notices: [NOTICE],
    });
    expect(document.headerText).toBe(
      'Guten Tag Herr Madsen,\nvielen Dank für Ihren Auftrag. Leistungszeitraum: 01.06.2027 – 30.06.2027.',
    );
    expect(document.footerText).toBe(
      'Bitte überweisen Sie 359,50\u00a0€ bis zum 28.06.2027 (14 Tage) unter Angabe von RE-2048.\nJana Petersen',
    );
    expect(document.items.map((item) => item.position)).toEqual([1, 2, 3]);
    expect(document.items.every((item) => item.taxCode === 'KU19')).toBe(true);
  });

  it('R-KU-02, R-KU-10: notices in order – § 19 first, then the notice for abroad', () => {
    const document = buildDocumentSnapshot({
      number: 'RE-2049',
      content: {
        ...example,
        placeOfSupply: 'EU_B2B',
        recipient: { ...example.recipient!, country: 'DK', vatId: 'DK12345678' },
      },
      issuer,
      taxMode: 'small_business',
      greeting: null,
    });
    expect(document.notices).toEqual([NOTICE, PLACE_OF_SUPPLY_NOTICES.EU_B2B]);
    expect(document.recipient.vatId).toBe('DK12345678');
  });

  it('R-NUM-01: a draft names the missing number in its texts, a finalized document its number', () => {
    const input = { content: example, issuer, taxMode: 'small_business', greeting: null } as const;
    const draft = buildDocumentSnapshot({ ...input, number: null });
    expect(draft.number).toBeNull();
    expect(draft.footerText).toContain(`unter Angabe von ${DRAFT_NUMBER_TEXT}.`);
    const final = buildDocumentSnapshot({ ...input, number: 'RE-1001' });
    expect(final.footerText).toContain('unter Angabe von RE-1001.');
    expect(final.footerText).not.toContain(DRAFT_NUMBER_TEXT);
  });

  it('a draft: no number, empty texts for what is missing, one service day', () => {
    const document = buildDocumentSnapshot({
      number: null,
      content: {
        ...example,
        recipient: null,
        serviceDate: '2027-06-10',
        servicePeriodStart: null,
        servicePeriodEnd: null,
        subject: null,
        headerText: 'Leistung am {{document.service_period}} {{foo.bar}}',
        footerText: null,
      },
      issuer,
      taxMode: null,
      greeting: null,
    });
    expect(documentSnapshotSchema.parse(document)).toEqual(document);
    expect(document).toMatchObject({
      number: null,
      subject: '',
      service: { date: '2027-06-10' },
      headerText: 'Leistung am 10.06.2027 {{foo.bar}}',
      footerText: '',
      notices: [],
      recipient: { name: '', addressLines: [] },
    });
  });
});
