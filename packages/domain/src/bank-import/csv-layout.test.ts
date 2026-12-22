// Proposals for the mapping step: layout of a file and columns by their names.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { detectCsvLayout, suggestFormats, suggestMapping } from './csv-layout.ts';

const bytesOf = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/csv/${name}`, import.meta.url)));
const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('detectCsvLayout', () => {
  it('Windows-1252, semicolon, header after the preamble, footer with other width', () => {
    expect(detectCsvLayout(bytesOf('semicolon-1252.csv'))).toEqual({
      encoding: 'windows-1252',
      delimiter: ';',
      headerRow: 5,
      footerRows: 1,
    });
  });

  it('UTF-8, comma, header in line 1 – commas inside quotes do not count', () => {
    expect(detectCsvLayout(bytesOf('comma-point.csv'))).toEqual({
      encoding: 'utf-8',
      delimiter: ',',
      headerRow: 1,
      footerRows: 0,
    });
  });

  it('UTF-8 with BOM, header in line 3; a sum line of the same width is not guessed', () => {
    expect(detectCsvLayout(bytesOf('debit-credit.csv'))).toEqual({
      encoding: 'utf-8',
      delimiter: ';',
      headerRow: 3,
      footerRows: 0,
    });
  });

  it('tab', () => {
    expect(detectCsvLayout(bytesOf('indicator.csv'))).toMatchObject({
      delimiter: '\t',
      headerRow: 1,
    });
  });

  it('something that is no table falls back to the defaults', () => {
    expect(detectCsvLayout(utf8('nur ein Satz ohne Spalten\n'))).toEqual({
      encoding: 'utf-8',
      delimiter: ';',
      headerRow: 1,
      footerRows: 0,
    });
  });
});

describe('suggestMapping', () => {
  it('German names with a signed amount', () => {
    expect(
      suggestMapping([
        'Buchungstag',
        'Valuta',
        'Auftraggeber/Empfänger',
        'IBAN',
        'Verwendungszweck',
        'Währung',
        'Betrag',
      ]),
    ).toEqual({
      bookingDate: 0,
      valueDate: 1,
      counterpartyName: 2,
      counterpartyIban: 3,
      reference: [4],
      currency: 5,
      amount: { kind: 'signed', column: 6 },
    });
  });

  it('English names; "Amount (EUR)" by its prefix', () => {
    expect(
      suggestMapping(['Date', 'Payee', 'Account number', 'Description', 'Amount (EUR)']),
    ).toMatchObject({
      bookingDate: 0,
      counterpartyName: 1,
      counterpartyIban: null,
      reference: [3],
      amount: { kind: 'signed', column: 4 },
    });
  });

  it('Soll and Haben become debit and credit; two reference columns in file order', () => {
    expect(
      suggestMapping([
        'Buchungsdatum',
        'Wertstellung',
        'Name',
        'Verwendungszweck',
        'Beschreibung',
        'Soll',
        'Haben',
      ]),
    ).toMatchObject({
      bookingDate: 0,
      valueDate: 1,
      counterpartyName: 2,
      reference: [3, 4],
      amount: { kind: 'debit_credit', debit: 5, credit: 6 },
    });
  });

  it('an amount with an S/H column becomes the indicator form', () => {
    expect(
      suggestMapping(['Buchungstag', 'Empfänger', 'Verwendungszweck', 'Betrag', 'S/H']),
    ).toMatchObject({
      amount: {
        kind: 'indicator',
        column: 3,
        indicator: 4,
        debitValues: ['S', 'Soll', 'D', 'Debit', '-'],
      },
    });
  });

  it('never proposes the own account as counterparty, and leaves unknown fields empty', () => {
    expect(suggestMapping(['Auftragskonto', 'Spalte X'])).toEqual({
      bookingDate: null,
      valueDate: null,
      counterpartyName: null,
      counterpartyIban: null,
      reference: [],
      currency: null,
      amount: { kind: 'signed', column: null },
    });
  });
});

describe('suggestFormats', () => {
  it('finds the date format that reads every cell, and the decimal separator', () => {
    expect(suggestFormats(['03.03.27', '12.03.27'], ['1.234,50', '-89,90'])).toEqual({
      dateFormat: 'DD.MM.YY',
      decimalSeparator: ',',
    });
    expect(suggestFormats(['2027-04-01'], ['4600.00'])).toEqual({
      dateFormat: 'YYYY-MM-DD',
      decimalSeparator: '.',
    });
    expect(suggestFormats(['13/05/2027', ''], ['10'])).toEqual({
      dateFormat: 'DD/MM/YYYY',
      decimalSeparator: ',',
    });
  });
});
