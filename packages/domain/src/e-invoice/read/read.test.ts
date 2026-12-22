import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { receiptDraftContentSchema } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import {
  E_INVOICE_MAX_LINES,
  eInvoiceSumsAddUp,
  extractEmbeddedXml,
  readEInvoice,
  readEInvoiceBytes,
  receiptDraftFromEInvoice,
  type EInvoice,
} from './index.ts';

const fixture = (name: string): string =>
  readFileSync(path.join(import.meta.dirname, 'fixtures', name), 'utf8');

const CII = fixture('cii-xrechnung.xml');
const UBL = fixture('ubl-invoice.xml');

function read(text: string): EInvoice {
  const result = readEInvoice(text);
  if (!result.ok) throw new Error(`not read: ${result.reason}`);
  return result.invoice;
}

const draftOf = (invoice: EInvoice) =>
  receiptDraftFromEInvoice(invoice, { direction: 'expense', contactId: null });

describe('readEInvoice – CII (XRechnung, ZUGFeRD)', () => {
  it('reads number, dates, parties, currency, lines, VAT groups and sums in cents', () => {
    const invoice = read(CII);
    expect(invoice).toMatchObject({
      syntax: 'cii',
      specification: 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
      typeCode: '380',
      number: 'DM-2027-0142',
      issueDate: '2027-02-05',
      dueDate: '2027-02-19',
      deliveryDate: '2027-02-03',
      period: null,
      currency: 'EUR',
      seller: { name: 'Druckerei Morgenrot GmbH', vatId: 'DE999999999', taxNumber: null },
      buyer: { name: 'Nordlicht Webstudio' },
      payeeIban: 'DE89370400440532013000',
      totals: {
        lineTotalCents: 13106,
        allowanceTotalCents: 0,
        chargeTotalCents: 0,
        taxBasisCents: 13106,
        taxCents: 1985,
        grandTotalCents: 15091,
        prepaidCents: 0,
        roundingCents: null,
        duePayableCents: 15091,
      },
    });
    expect(invoice.lines).toEqual([
      {
        id: '1',
        name: 'Visitenkarten & Briefbogen, 500 Stück',
        netCents: 8900,
        category: 'S',
        rateBp: 1900,
      },
      { id: '2', name: 'Fachbuch Typografie', netCents: 4206, category: 'S', rateBp: 700 },
    ]);
    expect(invoice.taxGroups).toEqual([
      { category: 'S', rateBp: 1900, basisCents: 8900, taxCents: 1691 },
      { category: 'S', rateBp: 700, basisCents: 4206, taxCents: 294 },
    ]);
    expect(eInvoiceSumsAddUp(invoice)).toBe(true);
  });

  it('reads a ZUGFeRD/Factur-X profile without lines (MINIMUM) from the sums alone', () => {
    const minimum = CII.replace(
      /<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/gu,
      '',
    );
    const invoice = read(minimum);
    expect(invoice.lines).toEqual([]);
    expect(eInvoiceSumsAddUp(invoice)).toBe(true);
  });
});

describe('readEInvoice – UBL 2.1', () => {
  it('reads an invoice with a document allowance, period and due date', () => {
    const invoice = read(UBL);
    expect(invoice).toMatchObject({
      syntax: 'ubl',
      typeCode: '380',
      isCreditNoteDocument: false,
      number: 'KL-27-011',
      issueDate: '2027-02-01',
      dueDate: '2027-02-15',
      period: { start: '2027-01-01', end: '2027-01-31' },
      currency: 'EUR',
      seller: {
        name: 'Kanzlei Lindgren Steuerberatung PartG',
        vatId: 'DE888888888',
        taxNumber: null,
      },
      payeeIban: 'DE89370400440532013000',
      totals: {
        lineTotalCents: 25000,
        allowanceTotalCents: 1000,
        chargeTotalCents: null,
        taxBasisCents: 24000,
        taxCents: 4560,
        grandTotalCents: 28560,
        prepaidCents: 0,
        duePayableCents: 28560,
      },
    });
    expect(invoice.taxGroups).toEqual([
      { category: 'S', rateBp: 1900, basisCents: 24000, taxCents: 4560 },
    ]);
    expect(eInvoiceSumsAddUp(invoice)).toBe(true);
  });

  it('recognises a credit note document', () => {
    const creditNote = UBL.replaceAll('Invoice-2', 'CreditNote-2')
      .replace('<ubl:Invoice ', '<ubl:CreditNote ')
      .replace('</ubl:Invoice>', '</ubl:CreditNote>')
      .replace(
        'InvoiceTypeCode>380</cbc:InvoiceTypeCode',
        'CreditNoteTypeCode>381</cbc:CreditNoteTypeCode',
      )
      .replaceAll('cac:InvoiceLine', 'cac:CreditNoteLine')
      .replaceAll('cbc:InvoicedQuantity', 'cbc:CreditedQuantity');
    const invoice = read(creditNote);
    expect(invoice).toMatchObject({ isCreditNoteDocument: true, typeCode: '381' });
    expect(invoice.lines).toHaveLength(1);
    expect(draftOf(invoice).findings).toContain('credit_note');
  });
});

describe('readEInvoice – hostile files (R-KU-05: read as data, nothing is loaded)', () => {
  it('refuses an external entity without loading anything', () => {
    const xxe = CII.replace(
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE x [<!ENTITY ext SYSTEM "file:///etc/passwd">]>',
    ).replace('DM-2027-0142', '&ext;');
    expect(readEInvoice(xxe)).toEqual({ ok: false, reason: 'declarations' });
  });

  it('refuses entity expansion ("billion laughs") and an internal DTD', () => {
    const bomb =
      '<?xml version="1.0"?><!DOCTYPE lolz [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;&lol;">]>' +
      '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100">&lol2;</rsm:CrossIndustryInvoice>';
    expect(readEInvoice(bomb)).toEqual({ ok: false, reason: 'declarations' });
  });

  it('refuses malformed XML, foreign XML, deep nesting, too many lines and oversized files', () => {
    expect(readEInvoice(CII.slice(0, 400))).toEqual({ ok: false, reason: 'xml_invalid' });
    expect(readEInvoice('<Document><Stmt/></Document>')).toEqual({
      ok: false,
      reason: 'not_an_e_invoice',
    });
    const deep = `${'<a>'.repeat(200)}${'</a>'.repeat(200)}`;
    expect(
      readEInvoice(
        `<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100">${deep}</rsm:CrossIndustryInvoice>`,
      ),
    ).toEqual({ ok: false, reason: 'xml_invalid' });
    const line =
      /<ram:IncludedSupplyChainTradeLineItem>[\s\S]*?<\/ram:IncludedSupplyChainTradeLineItem>/u.exec(
        CII,
      )?.[0];
    const many = CII.replace(line ?? '', (line ?? '').repeat(E_INVOICE_MAX_LINES + 1));
    expect(readEInvoice(many)).toEqual({ ok: false, reason: 'too_many_lines' });
    expect(readEInvoice(`${CII}${' '.repeat(5 * 1024 * 1024)}`)).toEqual({
      ok: false,
      reason: 'too_large',
    });
  });

  it('keeps markup in names as text and drops control characters', () => {
    const invoice = read(
      CII.replace(
        'Druckerei Morgenrot GmbH',
        '&lt;script&gt;alert(1)&lt;/script&gt;&#9;&#10; GmbH',
      ),
    );
    expect(invoice.seller.name).toBe('<script>alert(1)</script> GmbH');
  });

  it('reads bytes only as UTF-8', () => {
    expect(readEInvoiceBytes(new TextEncoder().encode(CII)).ok).toBe(true);
    expect(readEInvoiceBytes(new Uint8Array([0x3c, 0xff, 0xfe, 0x3e]))).toEqual({
      ok: false,
      reason: 'xml_invalid',
    });
  });

  it('turns amounts and rates in unexpected forms into null instead of guessing', () => {
    const invoice = read(
      CII.replace('<ram:GrandTotalAmount>150.91', '<ram:GrandTotalAmount>150,91').replace(
        '<ram:RateApplicablePercent>7.00',
        '<ram:RateApplicablePercent>7.125',
      ),
    );
    expect(invoice.totals.grandTotalCents).toBeNull();
    expect(invoice.taxGroups[1]?.rateBp).toBeNull();
    expect(eInvoiceSumsAddUp(invoice)).toBe(false);
  });
});

describe('receiptDraftFromEInvoice (RCP-13)', () => {
  it('R-BEL-04: fills the draft to the cent – one item per VAT group, tax only stated', () => {
    const draft = draftOf(read(CII));
    expect(draft.findings).toEqual([]);
    expect(receiptDraftContentSchema.parse(draft.content)).toEqual(draft.content);
    expect(draft.content).toMatchObject({
      direction: 'expense',
      number: 'DM-2027-0142',
      receiptDate: '2027-02-05',
      dueDate: '2027-02-19',
      serviceDate: '2027-02-03',
      servicePeriodStart: null,
      counterpartyName: 'Druckerei Morgenrot GmbH',
      reverseCharge: 'none',
      paymentMethod: 'bank',
    });
    expect(draft.content.items).toEqual([
      {
        categoryId: null,
        amountCents: 10591,
        description: 'Visitenkarten & Briefbogen, 500 Stück',
        privateSharePct: 0,
        details: {},
        statedTax: { rateBp: 1900, cents: 1691 },
      },
      {
        categoryId: null,
        amountCents: 4500,
        description: 'Fachbuch Typografie',
        privateSharePct: 0,
        details: {},
        statedTax: { rateBp: 700, cents: 294 },
      },
    ]);
    const total = draft.content.items.reduce((sum, item) => sum + (item.amountCents ?? 0), 0);
    expect(total).toBe(15091);
  });

  it('R-BEL-09: a UBL invoice with a period fills period, not day; allowance included', () => {
    const draft = draftOf(read(UBL));
    expect(draft.content).toMatchObject({
      number: 'KL-27-011',
      receiptDate: '2027-02-01',
      dueDate: '2027-02-15',
      serviceDate: null,
      servicePeriodStart: '2027-01-01',
      servicePeriodEnd: '2027-01-31',
      counterpartyName: 'Kanzlei Lindgren Steuerberatung PartG',
    });
    expect(draft.content.items).toEqual([
      {
        categoryId: null,
        amountCents: 28560,
        description: 'Steuerberatung Januar',
        privateSharePct: 0,
        details: {},
        statedTax: { rateBp: 1900, cents: 4560 },
      },
    ]);
  });

  it('leaves the amounts empty and names it when the sums do not add up', () => {
    const draft = draftOf(
      read(CII.replace('<ram:DuePayableAmount>150.91', '<ram:DuePayableAmount>150.90')),
    );
    expect(draft.findings).toEqual(['sums_inconsistent']);
    expect(draft.content.items).toEqual([
      {
        categoryId: null,
        amountCents: null,
        description: 'Visitenkarten & Briefbogen, 500 Stück; Fachbuch Typografie',
        privateSharePct: 0,
        details: {},
        statedTax: null,
      },
    ]);
    // Everything else is still taken.
    expect(draft.content.number).toBe('DM-2027-0142');
  });

  it('leaves the amounts empty for another currency and hints at reverse charge', () => {
    const foreign = draftOf(
      read(CII.replace('<ram:InvoiceCurrencyCode>EUR', '<ram:InvoiceCurrencyCode>CHF')),
    );
    expect(foreign.findings).toEqual(['foreign_currency']);
    expect(foreign.content.items[0]?.amountCents).toBeNull();

    const reverse = draftOf(
      read(
        CII.replaceAll(
          '<ram:CategoryCode>S</ram:CategoryCode>\n          <ram:RateApplicablePercent>7',
          '<ram:CategoryCode>AE</ram:CategoryCode>\n          <ram:RateApplicablePercent>7',
        ),
      ),
    );
    expect(reverse.findings).toContain('reverse_charge');
    expect(reverse.content.reverseCharge).toBe('none');
  });

  it('is deterministic', () => {
    expect(draftOf(read(CII))).toEqual(draftOf(read(CII)));
  });
});

// ── hybrid PDF (ZUGFeRD / Factur-X) ─────────────────────────────────────────────────────────

/** A minimal PDF with one embedded file stream – enough for the extractor, invented content. */
function pdfWith(
  xml: string,
  options: { flate?: boolean; filter?: string; indirectLength?: boolean } = {},
): Uint8Array {
  const data =
    options.flate === false ? Buffer.from(xml, 'utf8') : deflateSync(Buffer.from(xml, 'utf8'));
  const filter = options.filter ?? (options.flate === false ? '' : '/Filter /FlateDecode ');
  const length = options.indirectLength ? '9 0 R' : String(data.length);
  const head = Buffer.from(
    '%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n' +
      `4 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml ${filter}/Length ${length} /Params << /Size ${String(xml.length)} >> >>\nstream\n`,
    'latin1',
  );
  const tail = Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1');
  return new Uint8Array(Buffer.concat([head, data, tail]));
}

describe('extractEmbeddedXml', () => {
  it('R-KU-05: takes the XML out of a hybrid PDF, compressed or not', () => {
    expect(extractEmbeddedXml(pdfWith(CII))).toEqual([CII.trimEnd()]);
    expect(extractEmbeddedXml(pdfWith(CII, { flate: false }))).toEqual([CII.trimEnd()]);
    expect(extractEmbeddedXml(pdfWith(CII, { indirectLength: true }))).toEqual([CII.trimEnd()]);
  });

  it('finds nothing in a PDF without embedded files, in other filters and in non-PDFs', () => {
    expect(
      extractEmbeddedXml(new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n')),
    ).toEqual([]);
    expect(extractEmbeddedXml(pdfWith(CII, { filter: '/Filter /LZWDecode ' }))).toEqual([]);
    expect(extractEmbeddedXml(new TextEncoder().encode(CII))).toEqual([]);
  });

  it('stops at the size limit of an inflated file (no zip bomb)', () => {
    const big = `<a>${'x'.repeat(200_000)}</a>`;
    expect(extractEmbeddedXml(pdfWith(big), { maxFiles: 5, maxBytes: 10_000 })).toEqual([]);
    expect(extractEmbeddedXml(pdfWith(big), { maxFiles: 5, maxBytes: 300_000 })).toHaveLength(1);
  });

  it('looks at no more embedded files than allowed', () => {
    const one = pdfWith(CII);
    const two = new Uint8Array(
      Buffer.concat([Buffer.from(one), Buffer.from(pdfWith(UBL).subarray(9))]),
    );
    expect(extractEmbeddedXml(two)).toHaveLength(2);
    expect(extractEmbeddedXml(two, { maxFiles: 1, maxBytes: 1_000_000 })).toHaveLength(1);
  });
});
