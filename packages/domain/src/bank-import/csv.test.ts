import { describe, expect, it } from 'vitest';
import { readCsv } from './csv.ts';

describe('R-BANK-01: CSV reader after RFC 4180', () => {
  it('reads plain fields with \\n and \\r\\n and numbers the lines', () => {
    const records = readCsv('a,b,c\r\n1,2,3\n4,5,6\n');
    expect(records.map((r) => r.fields)).toEqual([
      ['a', 'b', 'c'],
      ['1', '2', '3'],
      ['4', '5', '6'],
    ]);
    expect(records.map((r) => r.line)).toEqual([1, 2, 3]);
    expect(records[1]?.raw).toBe('1,2,3');
  });

  it('reads quoted fields with commas, doubled quotes and line breaks', () => {
    const [record, next] = readCsv('"a,b","say ""hi""","x\ny"\nlast,line,here');
    expect(record?.fields).toEqual(['a,b', 'say "hi"', 'x\ny']);
    expect(record?.raw).toBe('"a,b","say ""hi""","x\ny"');
    expect(next?.line).toBe(3);
  });

  it('removes a BOM at the start and keeps empty fields', () => {
    const [record] = readCsv('\uFEFFa,,c');
    expect(record?.fields).toEqual(['a', '', 'c']);
  });

  it('skips empty lines and keeps a quote in the middle of a field as text', () => {
    const records = readCsv('a,b\n\n5" nails,x\n');
    expect(records.map((r) => r.fields)).toEqual([
      ['a', 'b'],
      ['5" nails', 'x'],
    ]);
  });

  it('marks a file that ends inside quotes', () => {
    const records = readCsv('a,b\n1,"open');
    expect(records[1]?.unterminated).toBe(true);
  });

  it('never interprets the content: formulas and markup stay text', () => {
    const [record] = readCsv(
      '"=HYPERLINK(""http://billjack.example"",""x"")",+49 1,@SUM(1),<script>',
    );
    expect(record?.fields).toHaveLength(4);
    expect(record?.fields[0]).toBe('=HYPERLINK("http://billjack.example","x")');
    expect(record?.fields[2]).toBe('@SUM(1)');
  });
});
