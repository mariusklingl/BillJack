import type { DocumentIssuer } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { partialCorrectionOf, type CorrectionBase } from './calculate.ts';
import { buildCorrectionSnapshot } from './document.ts';

const issuer: DocumentIssuer = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: null,
  addressLines: ['Musterweg 12', '24103 Kiel'],
  country: 'DE',
  phone: null,
  email: 'hallo@billjack.example',
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  bank: null,
  logoFileId: null,
  smallBusinessNotice: 'Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).',
};

const base: CorrectionBase = {
  items: [
    {
      position: 1,
      quantityMilli: 3000,
      unitPriceCents: 8500,
      discount: null,
      amountCents: 25500,
      netCents: 25500,
      creditedAmountCents: 0,
      creditedDiscountCents: 0,
    },
    {
      position: 2,
      quantityMilli: 1000,
      unitPriceCents: 1200,
      discount: null,
      amountCents: 1200,
      netCents: 1200,
      creditedAmountCents: 0,
      creditedDiscountCents: 0,
    },
  ],
  subtotalCents: 26700,
  totalDiscount: null,
  totalDiscountCents: 0,
  grossCents: 26700,
  creditedSubtotalCents: 0,
  creditedTotalDiscountCents: 0,
  creditedCents: 0,
};

describe('buildCorrectionSnapshot', () => {
  it('R-KOR-01, R-KU-02: names the invoice, keeps the invoice line numbers and the notice', () => {
    const result = partialCorrectionOf(base, [
      { position: 2, quantityMilli: 1000, unitPriceCents: 1200 },
    ]);
    if (!result.ok || !result.calculation) throw new Error('refused');
    const sheet = buildCorrectionSnapshot({
      number: 'RK-1001',
      correction: {
        kind: 'partial',
        invoiceNumber: 'RE-1001',
        invoiceDate: '2027-06-14',
        reason: 'Domain nicht verlängert',
      },
      recipient: {
        name: 'Tischlerei Holzwerk GmbH',
        contactPerson: null,
        addressLines: ['Werftstraße 8', '24143 Kiel'],
        country: 'DE',
        vatId: null,
        number: 'K-1001',
      },
      placeOfSupply: 'DE',
      serviceDate: '2027-06-10',
      servicePeriodStart: null,
      servicePeriodEnd: null,
      reference: null,
      invoiceDate: '2027-07-02',
      subject: 'Korrektur zu Website-Pflege Juni',
      headerText: 'Wir korrigieren {{correction.invoice_number}} vom {{correction.invoice_date}}.',
      footerText: 'Betrag: {{document.total}}',
      calculation: result.calculation,
      itemTexts: [
        { position: 1, name: 'Website-Pflege', description: null, unit: 'Std.' },
        { position: 2, name: 'Domain', description: 'example.example', unit: 'Jahr' },
      ],
      issuer,
      taxMode: 'small_business',
      greeting: null,
    });
    expect(sheet).toMatchObject({
      kind: 'correction',
      number: 'RK-1001',
      correction: { invoiceNumber: 'RE-1001', invoiceDate: '2027-06-14' },
      dueDate: null,
      service: { date: '2027-06-10' },
      headerText: 'Wir korrigieren RE-1001 vom 14.06.2027.',
      grossCents: -1200,
      notices: [issuer.smallBusinessNotice],
    });
    expect(sheet.footerText).toMatch(/^Betrag: −12,00/);
    expect(sheet.items).toEqual([
      expect.objectContaining({
        position: 2,
        name: 'Domain',
        unit: 'Jahr',
        quantityMilli: -1000,
        unitPriceCents: 1200,
        grossCents: -1200,
      }),
    ]);
  });
});
