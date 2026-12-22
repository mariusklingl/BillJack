// Proposals for the mapping step: how a CSV file is laid out and which column
// is probably which field. Only proposals – nothing here is stored or imported without the user
// confirming it in the step "Spalten zuordnen". Pure functions; they also run in the browser.
import {
  CSV_DATE_FORMATS,
  CSV_DELIMITERS,
  MAX_CSV_FOOTER_ROWS,
  MAX_CSV_HEADER_ROW,
  type CsvDateFormat,
  type CsvDecimalSeparator,
  type CsvDelimiter,
  type CsvEncoding,
} from '@billjack/contracts';
import { readCsv } from './csv.ts';
import { decodeCsvBytes, parseCsvAmount, parseCsvDate } from './mapped-csv.ts';

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

export interface CsvLayout {
  readonly encoding: CsvEncoding;
  readonly delimiter: CsvDelimiter;
  /** Line of the header (counting from 1). */
  readonly headerRow: number;
  /** Non-blank lines at the end with another number of cells than the header. */
  readonly footerRows: number;
}

/** UTF-8 if the bytes are valid UTF-8 (with or without BOM), otherwise Windows-1252. */
export function detectEncoding(bytes: Uint8Array): CsvEncoding {
  if (UTF8_BOM.every((byte, index) => bytes[index] === byte)) return 'utf-8';
  return decodeCsvBytes(bytes, 'utf-8') === null ? 'windows-1252' : 'utf-8';
}

const LOOK_AHEAD = 12;

/** Cells of one physical line, quotes respected. */
const cellsOf = (line: string, delimiter: CsvDelimiter): readonly string[] =>
  readCsv(line, delimiter)[0]?.fields ?? [];

interface Candidate {
  readonly delimiter: CsvDelimiter;
  readonly headerRow: number;
  readonly width: number;
  /** Following lines with the same number of cells. */
  readonly support: number;
}

/**
 * The header is the first line that has at least two cells and is followed by lines with the same
 * number of cells; the delimiter is the one with the most such lines (then the most cells).
 */
function bestCandidate(lines: readonly string[]): Candidate | null {
  let best: Candidate | null = null;
  for (const delimiter of CSV_DELIMITERS) {
    const widths = lines.map((line) => (line.trim() === '' ? 0 : cellsOf(line, delimiter).length));
    for (let index = 0; index < Math.min(lines.length, MAX_CSV_HEADER_ROW); index += 1) {
      const width = widths[index] ?? 0;
      if (width < 2) continue;
      const following = widths
        .slice(index + 1)
        .filter((count) => count > 0)
        .slice(0, LOOK_AHEAD);
      const support = following.filter((count) => count === width).length;
      // Most of the lines that follow must agree – otherwise it is a preamble line.
      if (following.length > 0 && support * 2 < following.length) continue;
      const candidate: Candidate = { delimiter, headerRow: index + 1, width, support };
      if (
        best === null ||
        candidate.support > best.support ||
        (candidate.support === best.support && candidate.width > best.width)
      ) {
        best = candidate;
      }
      break; // the first fitting line of this delimiter is its header
    }
  }
  return best;
}

/** Delimiter, encoding, header line and footer lines of a CSV file – a proposal. */
export function detectCsvLayout(bytes: Uint8Array): CsvLayout {
  const encoding = detectEncoding(bytes);
  const text = decodeCsvBytes(bytes, encoding) ?? '';
  const lines = text.split(/\r?\n/u);
  const best = bestCandidate(lines.slice(0, MAX_CSV_HEADER_ROW + LOOK_AHEAD));
  if (!best) return { encoding, delimiter: ';', headerRow: 1, footerRows: 0 };
  // Footer: non-blank lines at the end whose number of cells differs from the header's.
  let footerRows = 0;
  for (let index = lines.length - 1; index >= best.headerRow; index -= 1) {
    const line = lines[index] ?? '';
    if (line.trim() === '') continue;
    if (cellsOf(line, best.delimiter).length === best.width) break;
    footerRows += 1;
    if (footerRows > MAX_CSV_FOOTER_ROWS) {
      footerRows = 0; // not a footer but a broken file: leave it to the reader to say so
      break;
    }
  }
  return { encoding, delimiter: best.delimiter, headerRow: best.headerRow, footerRows };
}

// ── columns ─────────────────────────────────────────────────────────────────────────────────

/** A mapping while it is being made: fields may still be empty. */
export interface MappingDraft {
  bookingDate: number | null;
  valueDate: number | null;
  counterpartyName: number | null;
  counterpartyIban: number | null;
  reference: number[];
  currency: number | null;
  amount:
    | { kind: 'signed'; column: number | null }
    | { kind: 'debit_credit'; debit: number | null; credit: number | null }
    | { kind: 'indicator'; column: number | null; indicator: number | null; debitValues: string[] };
}

/** What usually marks money out in an indicator column. */
export const DEFAULT_DEBIT_VALUES = ['S', 'Soll', 'D', 'Debit', '-'];

/** Lower case, umlauts written out, only letters and digits: `Betrag (€)` → `betrag`. */
export function headerKey(cell: string): string {
  return cell
    .trim()
    .toLowerCase()
    .replace(/ä/gu, 'ae')
    .replace(/ö/gu, 'oe')
    .replace(/ü/gu, 'ue')
    .replace(/ß/gu, 'ss')
    .replace(/[^a-z0-9]/gu, '');
}

// German and English names banks give their columns, written as `headerKey` gives them. A name
// that is only a prefix of longer headers (`betrag` for `betrag (eur)`) is matched as a prefix.
const SYNONYMS = {
  bookingDate: [
    'buchungstag',
    'buchungsdatum',
    'buchung',
    'datum',
    'bookingdate',
    'transactiondate',
    'date',
    'buchungstagdatum',
  ],
  valueDate: ['wertstellung', 'valuta', 'valutadatum', 'wertstellungsdatum', 'valuedate'],
  counterpartyName: [
    'namezahlungsbeteiligter',
    'zahlungsbeteiligter',
    'beguenstigterzahlungspflichtiger',
    'beguenstigterauftraggeber',
    'auftraggeberbeguenstigter',
    'empfaengerauftraggeber',
    'auftraggeberempfaenger',
    'zahlungsempfaengerzahlungspflichtiger',
    'zahlungsempfaenger',
    'empfaenger',
    'auftraggeber',
    'gegenpartei',
    'name',
    'partnername',
    'counterparty',
    'counterpartyname',
    'payee',
    'beneficiary',
  ],
  counterpartyIban: [
    'ibanzahlungsbeteiligter',
    'kontonummeriban',
    'iban',
    'gegenkontoiban',
    'gegenkonto',
    'partneriban',
    'counterpartyiban',
    'kontonummer',
  ],
  reference: [
    'verwendungszweck',
    'zweck',
    'paymentreference',
    'reference',
    'buchungsdetails',
    'beschreibung',
    'description',
    'memo',
  ],
  currency: ['waehrung', 'currency', 'whrg', 'wahrung'],
  amount: ['betrag', 'umsatz', 'amount', 'betrageur', 'umsatzeur', 'amounteur', 'betragineur'],
  debit: ['soll', 'belastung', 'ausgang', 'debit', 'sollbetrag'],
  credit: ['haben', 'gutschrift', 'eingang', 'credit', 'habenbetrag'],
  indicator: ['sollhaben', 'sh', 'kennzeichen', 'debitcredit', 'creditdebit', 'cdtdbt', 'dbtcdt'],
} as const satisfies Record<string, readonly string[]>;

/** Headers of the own account: never the counterparty. */
const OWN_ACCOUNT = /^(auftragskonto|eigenes?konto|ownaccount|kontoinhaber)/u;
const PREFIX_MIN = 5;

/**
 * Which column is probably which field, by the names banks commonly use – a proposal for the
 * mapping step, never applied without confirmation. Each column is proposed for one field only.
 */
export function suggestMapping(header: readonly string[]): MappingDraft {
  const keys = header.map(headerKey);
  const used = new Set<number>();
  const find = (names: readonly string[]): number | null => {
    for (const exact of [true, false]) {
      for (const name of names) {
        if (!exact && name.length < PREFIX_MIN) continue;
        const index = keys.findIndex(
          (key, column) =>
            !used.has(column) &&
            !OWN_ACCOUNT.test(key) &&
            (exact ? key === name : key.startsWith(name)),
        );
        if (index >= 0) {
          used.add(index);
          return index;
        }
      }
    }
    return null;
  };
  // Order matters: specific fields first, so `datum` is not taken for the value date.
  const bookingDate = find(SYNONYMS.bookingDate);
  const valueDate = find(SYNONYMS.valueDate);
  const counterpartyIban = find(SYNONYMS.counterpartyIban);
  const debit = find(SYNONYMS.debit);
  const credit = find(SYNONYMS.credit);
  const indicator = find(SYNONYMS.indicator);
  const amountColumn = debit !== null && credit !== null ? null : find(SYNONYMS.amount);
  const currency = find(SYNONYMS.currency);
  const counterpartyName = find(SYNONYMS.counterpartyName);
  const reference: number[] = [];
  for (let next = find(SYNONYMS.reference); next !== null; next = find(SYNONYMS.reference)) {
    reference.push(next);
  }
  reference.sort((a, b) => a - b);

  let amount: MappingDraft['amount'];
  if (debit !== null && credit !== null) amount = { kind: 'debit_credit', debit, credit };
  else if (indicator !== null && amountColumn !== null) {
    amount = {
      kind: 'indicator',
      column: amountColumn,
      indicator,
      debitValues: [...DEFAULT_DEBIT_VALUES],
    };
  } else amount = { kind: 'signed', column: amountColumn };
  return {
    bookingDate,
    valueDate,
    counterpartyName,
    counterpartyIban,
    reference,
    currency,
    amount,
  };
}

/**
 * Date format and decimal separator that read the sample cells – a proposal. The date format is
 * the first that reads every non-empty date cell; the decimal separator is the one of the first
 * amount cell that shows decimals.
 */
export function suggestFormats(
  dates: readonly string[],
  amounts: readonly string[],
): { dateFormat: CsvDateFormat; decimalSeparator: CsvDecimalSeparator } {
  const filled = dates.map((cell) => cell.trim()).filter((cell) => cell !== '');
  const dateFormat =
    CSV_DATE_FORMATS.find(
      (format) => filled.length > 0 && filled.every((cell) => parseCsvDate(cell, format) !== null),
    ) ?? 'DD.MM.YYYY';
  let decimalSeparator: CsvDecimalSeparator = ',';
  for (const cell of amounts) {
    const value = cell.trim();
    if (/\d,\d{1,2}$/u.test(value) && parseCsvAmount(value, ',') !== null) break;
    if (/\d\.\d{1,2}$/u.test(value) && parseCsvAmount(value, '.') !== null) {
      decimalSeparator = '.';
      break;
    }
  }
  return { dateFormat, decimalSeparator };
}
