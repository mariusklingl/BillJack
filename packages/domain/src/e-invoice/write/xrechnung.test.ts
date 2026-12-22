// XRechnung (CII) of a finalized invoice (INV-20): the sums are the snapshot's to
// the cent, the small-business regime is category E with its reason (R-KU-02), texts are escaped
// and cleaned for XML 1.0, and what XRechnung requires but is missing is named. Read back with the
// e-invoice reader of the inbox (round trip) and with the XML parser of the same library.
import type { DocumentItem, DocumentSnapshot } from '@billjack/contracts';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { describe, expect, it } from 'vitest';
import {
  buildXRechnung,
  splitAddress,
  unitCodeOf,
  xmlAmountToCents,
  xmlText,
  type XRechnungExtras,
} from './index.ts';
import { eInvoiceSumsAddUp, readEInvoice } from '../read/index.ts';

const item = (position: number, overrides: Partial<DocumentItem> = {}): DocumentItem => ({
  position,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 12_000,
  unit: 'Std.',
  unitPriceCents: 8500,
  discount: null,
  discountCents: 0,
  taxCode: 'KU19',
  taxRateBp: 0,
  netCents: 102_000,
  taxCents: 0,
  grossCents: 102_000,
  ...overrides,
});

const invoice: DocumentSnapshot = {
  kind: 'invoice',
  number: 'RE-1001',
  correction: null,
  issuer: {
    name: 'Nordlicht Webstudio',
    nameAddition: null,
    owner: 'Jana Petersen',
    legalForm: null,
    addressLines: ['Musterweg 12', '24103 Kiel'],
    country: 'DE',
    phone: '0431 000000',
    email: 'hallo@billjack.example',
    website: null,
    taxNumber: '12/345/67890',
    vatId: null,
    bank: {
      bankName: 'Beispielbank',
      iban: 'DE89 3704 0044 0532 0130 00',
      bic: null,
      holder: 'Jana Petersen',
    },
    logoFileId: null,
    smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
  },
  recipient: {
    name: 'Tischlerei Holzwerk GmbH',
    contactPerson: 'Tobias Lenz',
    addressLines: ['Werftstraße 8', '24143 Kiel'],
    country: 'DE',
    vatId: null,
    number: 'K-1001',
  },
  invoiceDate: '2027-03-05',
  service: { date: '2027-03-01' },
  dueDate: '2027-03-19',
  paymentTermDays: 14,
  reference: null,
  subject: 'Website-Pflege März',
  headerText: '',
  footerText: '',
  items: [
    item(1),
    item(2, {
      name: 'Hosting',
      quantityMilli: 1000,
      unit: 'Monat',
      unitPriceCents: 2000,
      discount: { type: 'amount', cents: 500 },
      discountCents: 500,
      netCents: 1500,
      grossCents: 1500,
    }),
  ],
  subtotalCents: 103_500,
  totalDiscount: { type: 'amount', cents: 3500 },
  totalDiscountCents: 3500,
  netCents: 100_000,
  taxCents: 0,
  grossCents: 100_000,
  currency: 'EUR',
  taxMode: 'small_business',
  placeOfSupply: 'DE',
  notices: ['Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.'],
};

const extras: XRechnungExtras = {
  buyerEmail: 'buchhaltung@holzwerk.example',
  buyerReference: null,
};

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false,
});

function written(document: DocumentSnapshot = invoice): string {
  const result = buildXRechnung(document, extras);
  if (!result.ok) throw new Error(`expected XML, got ${JSON.stringify(result)}`);
  return result.xml;
}

type Node = Record<string, unknown>;
const at = (node: unknown, ...path: string[]): unknown =>
  path.reduce<unknown>((current, key) => (current as Node | undefined)?.[key], node);
const textOf = (node: unknown): string =>
  typeof node === 'object' && node !== null ? String((node as Node)['#text']) : String(node);
const cents = (value: unknown): number => Math.round(Number(textOf(value)) * 100);

describe('buildXRechnung', () => {
  it('writes well-formed CII whose sums are the snapshot sums to the cent (read back)', () => {
    const xml = written();
    expect(XMLValidator.validate(xml)).toBe(true);
    const tree = parser.parse(xml) as Node;
    const root = at(tree, 'rsm:CrossIndustryInvoice');
    const settlement = at(
      root,
      'rsm:SupplyChainTradeTransaction',
      'ram:ApplicableHeaderTradeSettlement',
    );
    const sums = at(settlement, 'ram:SpecifiedTradeSettlementHeaderMonetarySummation');
    expect({
      lines: cents(at(sums, 'ram:LineTotalAmount')),
      allowances: cents(at(sums, 'ram:AllowanceTotalAmount')),
      basis: cents(at(sums, 'ram:TaxBasisTotalAmount')),
      tax: cents(at(sums, 'ram:TaxTotalAmount')),
      grand: cents(at(sums, 'ram:GrandTotalAmount')),
      due: cents(at(sums, 'ram:DuePayableAmount')),
    }).toEqual({
      lines: invoice.subtotalCents,
      allowances: invoice.totalDiscountCents,
      basis: invoice.netCents,
      tax: invoice.taxCents,
      grand: invoice.grossCents,
      due: invoice.grossCents,
    });
    const lines = at(
      root,
      'rsm:SupplyChainTradeTransaction',
      'ram:IncludedSupplyChainTradeLineItem',
    ) as Node[];
    expect(
      lines.map((line) =>
        cents(
          at(
            line,
            'ram:SpecifiedLineTradeSettlement',
            'ram:SpecifiedTradeSettlementLineMonetarySummation',
            'ram:LineTotalAmount',
          ),
        ),
      ),
    ).toEqual(invoice.items.map((entry) => entry.netCents));
    expect(textOf(at(root, 'rsm:ExchangedDocument', 'ram:ID'))).toBe('RE-1001');
    expect(textOf(at(root, 'rsm:ExchangedDocument', 'ram:TypeCode'))).toBe('380');
    expect(
      textOf(at(root, 'rsm:ExchangedDocument', 'ram:IssueDateTime', 'udt:DateTimeString')),
    ).toBe('20270305');
  });

  it('small business: category E, rate 0 and the exemption reason (R-KU-02)', () => {
    const tree = parser.parse(written()) as Node;
    const tax = at(
      tree,
      'rsm:CrossIndustryInvoice',
      'rsm:SupplyChainTradeTransaction',
      'ram:ApplicableHeaderTradeSettlement',
      'ram:ApplicableTradeTax',
    );
    expect(tax).toEqual({
      'ram:CalculatedAmount': '0.00',
      'ram:TypeCode': 'VAT',
      'ram:ExemptionReason': 'Kleinunternehmer gemäß § 19 Abs. 1 UStG',
      'ram:BasisAmount': '1000.00',
      'ram:CategoryCode': 'E',
      'ram:RateApplicablePercent': '0.00',
    });
    expect(written()).not.toMatch(/CategoryCode>S</);
  });

  it('names seller and buyer with addresses, e-mail, tax number, IBAN and the guideline', () => {
    const xml = written();
    expect(xml).toContain('urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0');
    expect(xml).toContain('<ram:PostcodeCode>24103</ram:PostcodeCode>');
    expect(xml).toContain('<ram:CityName>Kiel</ram:CityName>');
    expect(xml).toContain('<ram:ID schemeID="FC">12/345/67890</ram:ID>');
    expect(xml).toContain('<ram:URIID schemeID="EM">buchhaltung@holzwerk.example</ram:URIID>');
    expect(xml).toContain('<ram:IBANID>DE89370400440532013000</ram:IBANID>');
    expect(xml).toContain('<ram:TypeCode>58</ram:TypeCode>');
    expect(xml).toContain('<ram:BilledQuantity unitCode="HUR">12.000</ram:BilledQuantity>');
    expect(xml).toContain('<ram:BilledQuantity unitCode="MON">1.000</ram:BilledQuantity>');
    expect(xml).toContain('<ram:DueDateDateTime>');
    // BT-10 falls back to the invoice number without an order number.
    expect(xml).toContain('<ram:BuyerReference>RE-1001</ram:BuyerReference>');
  });

  it('a service period is the billing period', () => {
    const xml = written({ ...invoice, service: { start: '2027-02-01', end: '2027-02-28' } });
    expect(xml).toContain('<ram:BillingSpecifiedPeriod>');
    expect(xml).toContain('20270228');
    expect(xml).not.toContain('ActualDeliverySupplyChainEvent');
  });

  it('escapes <, &, ]]> and quotes in names and texts and drops characters XML 1.0 forbids', () => {
    const nasty = 'A <b> & "C" ]]> \u0001\u0008\uFFFE\uD800 Ende';
    const xml = written({
      ...invoice,
      subject: nasty,
      recipient: { ...invoice.recipient, name: nasty },
      items: invoice.items.map((entry, index) =>
        index === 0 ? { ...entry, name: nasty, description: '<![CDATA[x]]>' } : entry,
      ),
    });
    expect(XMLValidator.validate(xml)).toBe(true);
    expect(xml).not.toContain(']]>');
    expect(xml).not.toContain('<b>');
    expect(xml).toContain('A &lt;b&gt; &amp; &quot;C&quot; ]]&gt;  Ende');
    const forbidden = [...xml].filter((char) => {
      const code = char.codePointAt(0) ?? 0;
      const allowed =
        code === 0x9 ||
        code === 0xa ||
        code === 0xd ||
        (code >= 0x20 && code <= 0xd7ff) ||
        (code >= 0xe000 && code <= 0xfffd) ||
        code >= 0x10000;
      return !allowed;
    });
    expect(forbidden).toEqual([]);
    const tree = parser.parse(xml) as Node;
    const buyer = at(
      tree,
      'rsm:CrossIndustryInvoice',
      'rsm:SupplyChainTradeTransaction',
      'ram:ApplicableHeaderTradeAgreement',
      'ram:BuyerTradeParty',
      'ram:Name',
    );
    // Read back, the name is the original less the forbidden characters.
    expect(buyer).toBe('A <b> & "C" ]]>  Ende');
  });

  it('reads back with the same number, sums and line totals', () => {
    const result = buildXRechnung(invoice, extras);
    if (!result.ok) throw new Error('expected XML');
    const read = readEInvoice(result.xml);
    if (!read.ok) throw new Error(`not read: ${read.reason}`);
    expect(read.invoice).toMatchObject({ syntax: 'cii', number: 'RE-1001', currency: 'EUR' });
    expect(read.invoice.totals).toEqual({
      lineTotalCents: result.totals.lineTotalCents,
      allowanceTotalCents: result.totals.allowanceTotalCents,
      chargeTotalCents: 0,
      taxBasisCents: result.totals.taxBasisCents,
      taxCents: result.totals.taxCents,
      grandTotalCents: result.totals.grandTotalCents,
      prepaidCents: 0,
      roundingCents: null,
      duePayableCents: result.totals.duePayableCents,
    });
    expect(read.invoice.lines.map((line) => line.netCents)).toEqual(
      invoice.items.map((entry) => entry.netCents),
    );
    expect(eInvoiceSumsAddUp(read.invoice)).toBe(true);
    expect(result.totals).toEqual({
      lineTotalCents: invoice.subtotalCents,
      allowanceTotalCents: invoice.totalDiscountCents,
      taxBasisCents: invoice.netCents,
      taxCents: invoice.taxCents,
      grandTotalCents: invoice.grossCents,
      duePayableCents: invoice.grossCents,
    });
    expect(readEInvoice('<x/>')).toEqual({ ok: false, reason: 'not_an_e_invoice' });
  });

  it('refuses a document that declares a document type or entities', () => {
    const xml = written();
    const declared = xml.replace(
      /^(<\?xml[^>]*\?>)?/,
      '$1<!DOCTYPE x [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>',
    );
    expect(declared).not.toBe(xml);
    expect(readEInvoice(xml).ok).toBe(true);
    expect(readEInvoice(declared)).toEqual({ ok: false, reason: 'declarations' });
  });

  it('is deterministic', () => {
    expect(written()).toBe(written());
  });

  it('names what XRechnung requires and the snapshot lacks', () => {
    const result = buildXRechnung(
      {
        ...invoice,
        issuer: { ...invoice.issuer, phone: null, taxNumber: null },
        recipient: { ...invoice.recipient, addressLines: ['Werftstraße 8'], country: null },
      },
      { buyerEmail: null, buyerReference: null },
    );
    expect(result).toEqual({
      ok: false,
      missing: [
        'issuer_phone',
        'issuer_tax_id',
        'recipient_country',
        'recipient_postcode',
        'recipient_email',
      ],
    });
  });

  it('refuses corrections and sums that do not add up', () => {
    expect(
      buildXRechnung(
        {
          ...invoice,
          kind: 'correction',
          correction: {
            kind: 'cancellation',
            invoiceNumber: 'RE-1000',
            invoiceDate: '2027-03-01',
            reason: null,
          },
        },
        extras,
      ),
    ).toEqual({ ok: false, unsupported: 'not_an_invoice' });
    expect(buildXRechnung({ ...invoice, grossCents: 100_001 }, extras)).toEqual({
      ok: false,
      unsupported: 'sums_inconsistent',
    });
  });
});

describe('helpers', () => {
  it('unit codes after UN/ECE Rec. 20, C62 for anything unknown', () => {
    expect(
      ['Std.', 'Stunden', 'Tag', 'Monat', 'Stk.', 'pauschal', null, 'Seite'].map(unitCodeOf),
    ).toEqual(['HUR', 'HUR', 'DAY', 'MON', 'H87', 'LS', 'C62', 'C62']);
  });

  it('splits "zip city" from the last address line', () => {
    expect(splitAddress(['Werftstraße 8', 'Hinterhaus', '24143 Kiel'])).toEqual({
      street: ['Werftstraße 8', 'Hinterhaus'],
      postcode: '24143',
      city: 'Kiel',
    });
    expect(splitAddress(['Kiel'])).toEqual({ street: [], postcode: null, city: 'Kiel' });
  });

  it('reads amounts without floating point', () => {
    expect(['12.34', '-0.5', '7', '0.07', '1.234', 'x', null].map(xmlAmountToCents)).toEqual([
      1234,
      -50,
      700,
      7,
      null,
      null,
      null,
    ]);
  });

  it('keeps tabs, line breaks and emoji, drops control characters', () => {
    expect(xmlText('a\tb\nc\u0000d😀')).toBe('a\tb\ncd😀');
  });
});
