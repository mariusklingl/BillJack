import { describe, expect, it } from 'vitest';
import { csvCell, csvDocument, csvNumber, decimal } from './csv.ts';

describe('kernel csv', () => {
  it('defuses every formula start (docs/security.md §6) and keeps harmless text', () => {
    for (const start of ['=', '+', '-', '@', '\t', '\r']) {
      expect(csvCell(`${start}SUM(A1)`)).toMatch(/^"?'/u);
    }
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('Rechnung 12')).toBe('Rechnung 12');
    expect(csvCell('')).toBe('');
  });

  it('quotes separators, quotes and line breaks after defusing', () => {
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=a;b')).toBe(`"'=a;b"`);
    expect(csvCell('line\nbreak')).toBe('"line\nbreak"');
  });

  it('writes cents as decimal text', () => {
    expect(decimal(12_345)).toBe('123,45');
    expect(decimal(-500)).toBe('-5,00');
    expect(decimal(7)).toBe('0,07');
  });

  it('keeps a number a number, but never lets text pass as one', () => {
    expect(csvNumber('-5,00')).toBe('-5,00');
    expect(csvNumber('42')).toBe('42');
    expect(csvNumber('-5,00+1')).toBe("'-5,00+1");
    expect(csvNumber('=1+1')).toBe("'=1+1");
  });

  it('writes a document with BOM, header and CRLF; numbers stay real values', () => {
    const text = csvDocument(['Name', 'Betrag'], [['=evil', { number: decimal(-250) }]]);
    expect(text).toBe("\uFEFFName;Betrag\r\n'=evil;-2,50\r\n");
    expect(csvDocument(['a'], [['b']], { bom: false, delimiter: ',' })).toBe('a\r\nb\r\n');
  });

  it('quotes what holds the delimiter of the table – also a decimal comma in a comma table', () => {
    const rows = [['Muster, Max; Köln', { number: decimal(123456) }]] as const;
    expect(csvDocument(['Name, Ort'], rows, { bom: false, delimiter: ',' })).toBe(
      '"Name, Ort"\r\n"Muster, Max; Köln","1234,56"\r\n',
    );
    // In the semicolon table the comma is plain text and the number stays a number.
    expect(csvDocument(['Name, Ort'], rows, { bom: false })).toBe(
      'Name, Ort\r\n"Muster, Max; Köln";1234,56\r\n',
    );
  });
});
