// R-PAY-01: the GiroCode of a document comes from the same snapshot the PDF prints. Invented
// names; the IBAN is the published example IBAN.
import type { DocumentIssuer, DocumentSnapshot } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { buildDocumentSnapshot, type DocumentContent } from '../invoice/document-snapshot.ts';
import { documentPaymentCode } from './document.ts';
import { epcAmount } from './epc.ts';

const issuer: DocumentIssuer = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: null,
  addressLines: ['Musterweg 12', '24103 Kiel'],
  country: 'DE',
  phone: null,
  email: null,
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  bank: {
    bankName: 'Beispielbank Kiel',
    iban: 'DE89370400440532013000',
    bic: 'BJEXDE2KXXX',
    holder: 'Jana Petersen',
  },
  logoFileId: null,
  smallBusinessNotice: null,
};

const content: DocumentContent = {
  recipient: {
    name: 'Tischlerei Holzwerk GmbH',
    contactPerson: null,
    addressLines: ['Werftstraße 8', '24143 Kiel'],
    country: 'DE',
    vatId: null,
    number: '1003',
  },
  placeOfSupply: 'DE',
  invoiceDate: '2027-06-14',
  serviceDate: '2027-06-10',
  servicePeriodStart: null,
  servicePeriodEnd: null,
  paymentTermDays: 14,
  reference: null,
  subject: 'Website-Pflege Juni 2027',
  headerText: null,
  footerText: null,
  items: [
    {
      productId: null,
      name: 'Website-Pflege',
      description: null,
      quantityMilli: 2500,
      unit: 'Std.',
      unitPriceCents: 8550,
      discount: null,
    },
  ],
  totalDiscount: { type: 'amount', cents: 75 },
};

const invoice = (patch: Partial<DocumentSnapshot> = {}): DocumentSnapshot => ({
  ...buildDocumentSnapshot({
    number: 'RE-1001',
    content,
    issuer,
    taxMode: 'small_business',
    greeting: null,
  }),
  ...patch,
});

const on = { enabled: true } as const;

describe('R-PAY-01: documentPaymentCode', () => {
  it('golden: 2,5 × 85,50 € − 0,75 € = 213,00 €, holder, IBAN and number of the snapshot', () => {
    const document = invoice();
    expect(document.grossCents).toBe(21_300);
    expect(documentPaymentCode(document, on)).toEqual({
      payload:
        'BCD\n002\n1\nSCT\nBJEXDE2KXXX\nJana Petersen\nDE89370400440532013000\nEUR213.00\n\n\nRE-1001',
    });
  });

  it('amount, IBAN and number are the ones of the very object the PDF prints', () => {
    const document = invoice();
    const lines = documentPaymentCode(document, on)!.payload.split('\n');
    expect(lines[6]).toBe(document.issuer.bank!.iban);
    expect(lines[7]).toBe(epcAmount(document.grossCents));
    expect(lines[10]).toBe(document.number);
  });

  it('the name of the company stands in for an empty holder', () => {
    const document = invoice({ issuer: { ...issuer, bank: { ...issuer.bank!, holder: ' ' } } });
    expect(documentPaymentCode(document, on)!.payload.split('\n')[5]).toBe('Nordlicht Webstudio');
  });

  it('switch off → no code', () => {
    expect(documentPaymentCode(invoice(), { enabled: false })).toBeNull();
  });

  it('a draft (no number) → no code', () => {
    expect(documentPaymentCode(invoice({ number: null }), on)).toBeNull();
  });

  it('a correction or cancellation → no code', () => {
    expect(documentPaymentCode(invoice({ kind: 'correction' }), on)).toBeNull();
    expect(
      documentPaymentCode(
        invoice({
          correction: {
            kind: 'cancellation',
            invoiceNumber: 'RE-1000',
            invoiceDate: '2027-06-01',
            reason: null,
          },
        }),
        on,
      ),
    ).toBeNull();
  });

  it('a total of 0 or below → no code', () => {
    expect(documentPaymentCode(invoice({ grossCents: 0 }), on)).toBeNull();
    expect(documentPaymentCode(invoice({ grossCents: -100 }), on)).toBeNull();
  });

  it('no bank account on the documents, or an invalid IBAN → no code', () => {
    expect(documentPaymentCode(invoice({ issuer: { ...issuer, bank: null } }), on)).toBeNull();
    const wrong = { ...issuer, bank: { ...issuer.bank!, iban: 'DE88370400440532013000' } };
    expect(documentPaymentCode(invoice({ issuer: wrong }), on)).toBeNull();
  });
});
