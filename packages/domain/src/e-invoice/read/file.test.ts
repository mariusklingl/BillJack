import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { readEInvoiceFile } from './index.ts';

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(path.join(import.meta.dirname, 'fixtures', name)));

const CII = fixture('cii-xrechnung.xml');
const UBL = fixture('ubl-invoice.xml');
const encoder = new TextEncoder();

/** A minimal hybrid PDF with one compressed embedded file – invented content. */
function pdfWith(xml: Uint8Array): Uint8Array {
  const data = deflateSync(xml);
  const head = Buffer.from(
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n' +
      `4 0 obj\n<< /Type /EmbeddedFile /Subtype /text#2Fxml /Filter /FlateDecode /Length ${String(data.length)} >>\nstream\n`,
    'latin1',
  );
  const tail = Buffer.from('\nendstream\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n', 'latin1');
  return new Uint8Array(Buffer.concat([head, data, tail]));
}

const PLAIN_PDF = encoder.encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');

describe('readEInvoiceFile (RCP-13, the same for inbox and upload)', () => {
  it('R-KU-05: reads an XML file as CII', () => {
    const reading = readEInvoiceFile('application/xml', CII);
    expect(reading).not.toBe('unreadable');
    expect(reading).toMatchObject({
      embedded: false,
      invoice: { syntax: 'cii', number: 'DM-2027-0142' },
    });
  });

  it('R-KU-05: reads an XML file as UBL', () => {
    expect(readEInvoiceFile('application/xml', UBL)).toMatchObject({
      embedded: false,
      invoice: { syntax: 'ubl', number: 'KL-27-011' },
    });
  });

  it('R-KU-05: reads the XML embedded in a PDF (ZUGFeRD / Factur-X)', () => {
    expect(readEInvoiceFile('application/pdf', pdfWith(CII))).toMatchObject({
      embedded: true,
      invoice: { syntax: 'cii', number: 'DM-2027-0142' },
    });
  });

  it('a PDF without embedded XML, or with one that is no e-invoice, is a plain receipt', () => {
    expect(readEInvoiceFile('application/pdf', PLAIN_PDF)).toBeNull();
    expect(readEInvoiceFile('application/pdf', pdfWith(encoder.encode('<a><b>1</b></a>')))).toBe(
      null,
    );
  });

  it('an XML file that is no e-invoice is unreadable – also one with declarations', () => {
    expect(readEInvoiceFile('application/xml', encoder.encode('<a><b>1</b></a>'))).toBe(
      'unreadable',
    );
    expect(
      readEInvoiceFile(
        'application/xml',
        encoder.encode('<?xml version="1.0"?><!DOCTYPE r [<!ENTITY x "y">]><r>&x;</r>'),
      ),
    ).toBe('unreadable');
  });

  it('pictures carry no e-invoice, whatever their bytes say', () => {
    expect(readEInvoiceFile('image/png', CII)).toBeNull();
    expect(readEInvoiceFile('image/jpeg', CII)).toBeNull();
  });
});
