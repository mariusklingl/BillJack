// The `custom_csv` reader against invented bank files (fixtures/csv, see the README there).
import { readFileSync } from 'node:fs';
import type { BankCsvMapping } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { fingerprintInput, planImport, sequenceRows } from './fingerprint.ts';
import {
  columnsOutsideHeader,
  decodeCsvBytes,
  headerSignatureInput,
  parseCsvAmount,
  parseCsvDate,
  readMappedCsv,
  readMappedRow,
  sameHeader,
  splitCsvTable,
  type MappedLine,
  type MappedReadResult,
} from './mapped-csv.ts';

const bytesOf = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`./fixtures/csv/${name}`, import.meta.url)));

const textOf = (name: string, encoding: 'utf-8' | 'windows-1252' = 'utf-8'): string => {
  const text = decodeCsvBytes(bytesOf(name), encoding);
  if (text === null) throw new Error(`${name} is not ${encoding}`);
  return text;
};

// Signed amount, Windows-1252, header in line 5, one footer line.
const SEMICOLON: BankCsvMapping = {
  version: 1,
  file: { delimiter: ';', encoding: 'windows-1252', headerRow: 5, footerRows: 1 },
  dateFormat: 'DD.MM.YY',
  decimalSeparator: ',',
  columns: {
    bookingDate: 0,
    valueDate: 1,
    counterpartyName: 2,
    counterpartyIban: 3,
    reference: [4],
    currency: 5,
  },
  amount: { kind: 'signed', column: 6 },
};

const COMMA: BankCsvMapping = {
  version: 1,
  file: { delimiter: ',', encoding: 'utf-8', headerRow: 1, footerRows: 0 },
  dateFormat: 'YYYY-MM-DD',
  decimalSeparator: '.',
  columns: {
    bookingDate: 0,
    valueDate: null,
    counterpartyName: 1,
    counterpartyIban: 2,
    reference: [3],
    currency: null,
  },
  amount: { kind: 'signed', column: 4 },
};

const DEBIT_CREDIT: BankCsvMapping = {
  version: 1,
  file: { delimiter: ';', encoding: 'utf-8', headerRow: 3, footerRows: 1 },
  dateFormat: 'DD.MM.YYYY',
  decimalSeparator: ',',
  columns: {
    bookingDate: 0,
    valueDate: 1,
    counterpartyName: 2,
    counterpartyIban: null,
    reference: [3, 4],
    currency: null,
  },
  amount: { kind: 'debit_credit', debit: 5, credit: 6 },
};

const INDICATOR: BankCsvMapping = {
  version: 1,
  file: { delimiter: '\t', encoding: 'utf-8', headerRow: 1, footerRows: 0 },
  dateFormat: 'DD/MM/YYYY',
  decimalSeparator: ',',
  columns: {
    bookingDate: 0,
    valueDate: null,
    counterpartyName: 1,
    counterpartyIban: null,
    reference: [2],
    currency: null,
  },
  amount: { kind: 'indicator', column: 3, indicator: 4, debitValues: ['S', 'Soll'] },
};

const SIMPLE: BankCsvMapping = {
  version: 1,
  file: { delimiter: ';', encoding: 'utf-8', headerRow: 1, footerRows: 0 },
  dateFormat: 'DD.MM.YYYY',
  decimalSeparator: ',',
  columns: {
    bookingDate: 0,
    valueDate: null,
    counterpartyName: 1,
    counterpartyIban: null,
    reference: [2],
    currency: null,
  },
  amount: { kind: 'signed', column: 3 },
};

function linesOf(result: MappedReadResult): MappedLine[] {
  if (!result.ok) throw new Error(`refused: ${JSON.stringify(result)}`);
  return [...result.lines];
}

const movements = (result: MappedReadResult) =>
  linesOf(result).map((line) => {
    if (!line.result.ok) throw new Error(`line ${String(line.line)}: ${line.result.problem}`);
    return line.result.movement;
  });

describe('cells', () => {
  it.each([
    ['03.03.27', 'DD.MM.YY', '2027-03-03'],
    ['31.12.69', 'DD.MM.YY', '2069-12-31'],
    ['01.01.70', 'DD.MM.YY', '1970-01-01'],
    ['5.1.2027', 'DD.MM.YYYY', '2027-01-05'],
    ['2027-04-01', 'YYYY-MM-DD', '2027-04-01'],
    ['29/02/2028', 'DD/MM/YYYY', '2028-02-29'],
  ] as const)('reads the date %s as %s', (text, format, iso) => {
    expect(parseCsvDate(text, format)).toBe(iso);
  });

  it.each([
    ['31.02.2027', 'DD.MM.YYYY'],
    ['2027-04-01', 'DD.MM.YYYY'],
    ['03.03.2027', 'DD.MM.YY'],
    ['29/02/2027', 'DD/MM/YYYY'],
    ['', 'YYYY-MM-DD'],
  ] as const)('refuses the date %s in %s', (text, format) => {
    expect(parseCsvDate(text, format)).toBeNull();
  });

  it.each([
    ['1.234,56', ',', 123456],
    ['-1.234.567,89', ',', -123456789],
    ['1234,5', ',', 123450],
    ['-0,31', ',', -31],
    ['+12', ',', 1200],
    ['1,250.5', '.', 125050],
    ['-10.71', '.', -1071],
    ['0,00', ',', 0],
    ['-0,00', ',', 0],
  ] as const)('R-GELD-01: reads the amount %s with %s as %i cents', (text, decimal, cents) => {
    expect(parseCsvAmount(text, decimal)).toBe(cents);
  });

  it.each([
    ['1,234', ','], // three decimals
    ['1.23,45', ','], // a group of two
    ['1.234.56', '.'], // dot twice
    ['12,50 €', ','],
    ['EUR 12,50', ','],
    ['1e3', ','],
    ['', ','],
    ['--5', ','],
    ['1.000.000.000.000,00', ','], // beyond the limit
  ] as const)('R-GELD-01: refuses the amount %s with %s', (text, decimal) => {
    expect(parseCsvAmount(text, decimal)).toBeNull();
  });
});

describe('splitting the file', () => {
  it('skips the preamble, leaves out blank lines and the footer, keeps line numbers', () => {
    const split = splitCsvTable(textOf('semicolon-1252.csv', 'windows-1252'), SEMICOLON.file);
    if (!split.ok) throw new Error('no header');
    expect(split.table.header[2]).toBe('Auftraggeber/Empfänger');
    expect(split.table.records.map((record) => record.line)).toEqual([6, 7, 8, 9]);
  });

  it('a header line past the end or blank is missing', () => {
    expect(splitCsvTable('a;b\n1;2\n', { ...SIMPLE.file, headerRow: 5 })).toEqual({
      ok: false,
      reason: 'header_missing',
    });
    expect(splitCsvTable('x\n\na;b\n', { ...SIMPLE.file, headerRow: 2 })).toEqual({
      ok: false,
      reason: 'header_missing',
    });
  });

  it('Windows-1252 keeps umlauts; read as UTF-8 the bytes are refused', () => {
    expect(decodeCsvBytes(bytesOf('semicolon-1252.csv'), 'utf-8')).toBeNull();
    expect(decodeCsvBytes(bytesOf('semicolon-1252.csv'), 'windows-1252')).toContain(
      'Müller & Söhne',
    );
  });

  it('drops a UTF-8 byte order mark', () => {
    expect(textOf('debit-credit.csv').startsWith('Kontoauszug')).toBe(true);
  });
});

describe('reading with a mapping (R-BANK-01)', () => {
  it('semicolon, decimal comma, Windows-1252, quotes with delimiter, umlauts', () => {
    const read = readMappedCsv(textOf('semicolon-1252.csv', 'windows-1252'), SEMICOLON);
    expect(movements(read)).toEqual([
      {
        bookingDate: '2027-03-03',
        valueDate: '2027-03-03',
        counterpartyName: 'Bäckerei Sonnenkorn',
        counterpartyIban: 'DE26990123454000000004',
        type: 'other',
        reference: 'RE-2044; Wartung März',
        amountCents: 123450,
        original: null,
      },
      {
        bookingDate: '2027-03-05',
        valueDate: '2027-03-06',
        counterpartyName: 'Müller & Söhne Druck GmbH',
        counterpartyIban: 'DE51990123455000000005',
        type: 'other',
        reference: 'Flyer "Frühjahr"',
        amountCents: -8990,
        original: null,
      },
      expect.objectContaining({ bookingDate: '2027-03-05', amountCents: -8990 }),
      expect.objectContaining({ counterpartyIban: null, amountCents: -1071 }),
    ]);
    const first = linesOf(read)[0];
    expect(first?.line).toBe(6);
    expect(first?.raw).toMatchObject({ 'Auftraggeber/Empfänger': 'Bäckerei Sonnenkorn' });
  });

  it('comma, decimal point with thousands comma, one decimal, plus sign', () => {
    expect(movements(readMappedCsv(textOf('comma-point.csv'), COMMA))).toEqual([
      expect.objectContaining({ reference: 'Invoice 2051, April', amountCents: 460000 }),
      expect.objectContaining({ counterpartyIban: null, amountCents: -1071 }),
      expect.objectContaining({ bookingDate: '2027-04-15', amountCents: 125050 }),
    ]);
  });

  it('debit and credit columns; reference joined from two columns; footer left out', () => {
    expect(movements(readMappedCsv(textOf('debit-credit.csv'), DEBIT_CREDIT))).toEqual([
      expect.objectContaining({ amountCents: -1071, reference: 'Rechnung 88213 Kunde 42' }),
      expect.objectContaining({ amountCents: 460000, reference: 'RE-2051' }),
      // "3,50" in the debit column without minus is still money out.
      expect.objectContaining({
        amountCents: -350,
        reference: null,
        counterpartyName: 'Kontoführung',
      }),
    ]);
  });

  it('without the footer setting the sum line makes the whole file fail', () => {
    expect(
      readMappedCsv(textOf('debit-credit.csv'), {
        ...DEBIT_CREDIT,
        file: { ...DEBIT_CREDIT.file, footerRows: 0 },
      }),
    ).toEqual({ ok: false, reason: 'row', line: 7, column: 0, problem: 'booking_date_invalid' });
  });

  it('amount plus indicator column; markers compared without case', () => {
    expect(
      movements(readMappedCsv(textOf('indicator.csv'), INDICATOR)).map(
        (movement) => movement.amountCents,
      ),
    ).toEqual([-1071, 3999, -880]);
  });

  it('a line that cannot be read refuses the whole file with line and column', () => {
    expect(readMappedCsv(textOf('broken-row.csv'), SIMPLE)).toEqual({
      ok: false,
      reason: 'row',
      line: 3,
      column: 0,
      problem: 'booking_date_invalid',
    });
  });

  it('a mapped currency column must say EUR on every line', () => {
    const mapping: BankCsvMapping = {
      ...SIMPLE,
      columns: { ...SIMPLE.columns, reference: [], currency: 3 },
      amount: { kind: 'signed', column: 2 },
    };
    expect(readMappedCsv(textOf('foreign-currency.csv'), mapping)).toEqual({
      ok: false,
      reason: 'row',
      line: 3,
      column: 3,
      problem: 'currency_invalid',
    });
  });

  it.each([
    ['too few cells', 'Tag;Name;Zweck;Betrag\n01.05.2027;A;B\n', null, 'column_count'],
    ['a filled extra cell', 'Tag;Name;Zweck;Betrag\n01.05.2027;A;B;1,00;x\n', null, 'column_count'],
    ['an open quote', 'Tag;Name;Zweck;Betrag\n01.05.2027;"A;B;1,00\n', null, 'column_count'],
    [
      'an amount with three decimals',
      'Tag;Name;Zweck;Betrag\n01.05.2027;A;B;1,001\n',
      3,
      'amount_invalid',
    ],
    ['an empty amount', 'Tag;Name;Zweck;Betrag\n01.05.2027;A;B;\n', 3, 'amount_invalid'],
    ['an empty booking date', 'Tag;Name;Zweck;Betrag\n;A;B;1,00\n', 0, 'booking_date_invalid'],
  ] as const)('refuses the file for %s', (_case, text, column, problem) => {
    expect(readMappedCsv(text, SIMPLE)).toEqual({
      ok: false,
      reason: 'row',
      line: 2,
      column,
      problem,
    });
  });

  it('takes an empty trailing cell and skips blank lines – also ";;;"', () => {
    const lines = linesOf(
      readMappedCsv(
        'Tag;Name;Zweck;Betrag\n01.05.2027;A;B;1,00;\n;;;\n\n02.05.2027;C;D;-2,00\n',
        SIMPLE,
      ),
    );
    expect(lines.map((line) => line.line)).toEqual([2, 5]);
  });

  it('a line with 0 is shown as not a movement, not dropped silently', () => {
    const lines = linesOf(readMappedCsv('Tag;Name;Zweck;Betrag\n01.05.2027;A;B;0,00\n', SIMPLE));
    expect(lines[0]?.result).toEqual({ ok: false, problem: 'amount_zero', column: 3 });
  });

  it('debit and credit on one line is unreadable; an indicator line without marker too', () => {
    expect(readMappedRow(['01.05.2027', '', 'A', '', '', '1,00', '2,00'], 7, DEBIT_CREDIT)).toEqual(
      {
        ok: false,
        problem: 'amount_invalid',
        column: 6,
      },
    );
    expect(readMappedRow(['02/05/2027', 'A', 'B', '1,00', ' '], 5, INDICATOR)).toEqual({
      ok: false,
      problem: 'credit_debit_invalid',
      column: 4,
    });
    expect(readMappedRow(['02/05/2027', 'A', 'B', '-1,00', 'H'], 5, INDICATOR)).toMatchObject({
      ok: false,
      problem: 'amount_invalid',
    });
  });

  describe('R-BANK-01: debit/credit markers are known lists, an unknown one is unreadable', () => {
    const row = (marker: string) =>
      readMappedRow(['02/05/2027', 'Hosting Beispiel AG', 'Rechnung 4711', '119,00', marker], 5, {
        ...INDICATOR,
        amount: { kind: 'indicator', column: 3, indicator: 4, debitValues: ['S'] },
      });
    const cents = (marker: string): number | null => {
      const result = row(marker);
      return result.ok ? result.movement.amountCents : null;
    };

    it.each([
      'S',
      'Soll',
      'D',
      'Debit',
      'DR',
      'dr',
      'DBIT',
      'Belastung',
      'LASTSCHRIFT',
      '-',
      '\u2212',
      ' d r ',
    ])('R-BANK-01: "%s" means money out', (marker) => {
      expect(cents(marker)).toBe(-11900);
    });

    it.each(['H', 'Haben', 'C', 'Credit', 'CR', 'crdt', 'Gutschrift', '+', ' h '])(
      'R-BANK-01: "%s" means money in',
      (marker) => {
        expect(cents(marker)).toBe(11900);
      },
    );

    it.each(['X', 'Ausgang', 'DRX', 'Soll/Haben', '?', '0'])(
      'R-BANK-01: an unknown marker "%s" makes the line unreadable – never money in',
      (marker) => {
        expect(row(marker)).toEqual({ ok: false, problem: 'credit_debit_invalid', column: 4 });
      },
    );

    it('R-BANK-01: a debit value of the mapping counts in addition to the known ones', () => {
      const custom = readMappedRow(['02/05/2027', 'A', 'B', '5,00', 'Abgang'], 5, {
        ...INDICATOR,
        amount: { kind: 'indicator', column: 3, indicator: 4, debitValues: ['Abgang'] },
      });
      expect(custom.ok && custom.movement.amountCents).toBe(-500);
    });
  });

  it('a mapping that names a column the header does not have is refused', () => {
    const mapping: BankCsvMapping = { ...SIMPLE, amount: { kind: 'signed', column: 9 } };
    expect(readMappedCsv('Tag;Name;Zweck;Betrag\n', mapping)).toEqual({
      ok: false,
      reason: 'columns_outside',
      paths: ['amount.column'],
    });
    expect(columnsOutsideHeader(SIMPLE, 4)).toEqual([]);
  });

  it('cell contents are data: a formula stays text', () => {
    const [movement] = movements(
      readMappedCsv('Tag;Name;Zweck;Betrag\n01.05.2027;=HYPERLINK("x");@SUM(A1);1,00\n', SIMPLE),
    );
    expect(movement?.counterpartyName).toBe('=HYPERLINK("x")');
    expect(movement?.reference).toBe('@SUM(A1)');
  });
});

describe('header signature (R-BANK-01)', () => {
  it('ignores case and surrounding spaces, but not order or a renamed column', () => {
    const header = ['Buchungstag', 'Betrag'];
    expect(sameHeader(header, [' buchungstag ', 'BETRAG'])).toBe(true);
    expect(headerSignatureInput(header)).toBe(headerSignatureInput([' buchungstag', 'BETRAG ']));
    expect(sameHeader(header, ['Betrag', 'Buchungstag'])).toBe(false);
    expect(sameHeader(header, ['Buchungstag', 'Umsatz'])).toBe(false);
    expect(sameHeader(header, ['Buchungstag', 'Betrag', 'Währung'])).toBe(false);
    expect(headerSignatureInput(header)).not.toBe(headerSignatureInput(['Betrag', 'Buchungstag']));
  });
});

describe('fingerprint (R-BANK-02, R-BANK-03)', () => {
  const fingerprinted = (result: MappedReadResult) =>
    sequenceRows(
      linesOf(result).flatMap((line) =>
        line.result.ok
          ? [
              {
                fingerprint: fingerprintInput(line.result.fingerprintColumns),
                bookingDate: line.result.movement.bookingDate,
                amountCents: line.result.movement.amountCents,
              },
            ]
          : [],
      ),
    );

  it('R-BANK-02: identical lines of one file count up', () => {
    const rows = fingerprinted(
      readMappedCsv(textOf('semicolon-1252.csv', 'windows-1252'), SEMICOLON),
    );
    expect(rows.map((row) => row.seq)).toEqual([1, 1, 2, 1]);
  });

  it('R-BANK-03: the same file twice gives nothing new; an overlapping one only its new lines', () => {
    const base = 'Tag;Name;Zweck;Betrag\n01.05.2027;A;B;1,00\n02.05.2027;C;D;-2,00\n';
    const first = fingerprinted(readMappedCsv(base, SIMPLE));
    const stored = new Map<string, number>();
    for (const row of first)
      stored.set(row.fingerprint, Math.max(stored.get(row.fingerprint) ?? 0, row.seq));
    expect(planImport(fingerprinted(readMappedCsv(base, SIMPLE)), stored).fresh).toHaveLength(0);
    const overlap = 'Tag;Name;Zweck;Betrag\n02.05.2027;C;D;-2,00\n03.05.2027;E;F;3,00\n';
    const plan = planImport(fingerprinted(readMappedCsv(overlap, SIMPLE)), stored);
    expect(plan.fresh.map((row) => row.bookingDate)).toEqual(['2027-05-03']);
  });

  it('R-BANK-02: the read values count, not how the cells are written', () => {
    const a = fingerprinted(
      readMappedCsv('Tag;Name;Zweck;Betrag\n05.01.2027;A  B;x;1.234,50\n', SIMPLE),
    );
    const b = fingerprinted(
      readMappedCsv('Tag;Name;Zweck;Betrag\n5.1.2027; A B ;x;1234,5\n', SIMPLE),
    );
    expect(a[0]?.fingerprint).toBe(b[0]?.fingerprint);
  });
});
