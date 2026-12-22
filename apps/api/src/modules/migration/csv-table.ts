// Reading a CSV file for the data takeover: the layout is proposed from the bytes, the mapping is
// chosen on screen (`ColumnMapper`), and a line is read cell by cell with that mapping. The CSV
// reader, the encoding and the number and date parsers are the ones of the bank import
// (`@billjack/domain`): nothing is written twice. What stands in the file is data – a cell is
// never run, never treated as a formula and never written to a log or an event.
import {
  IMPORT_FIELDS,
  MAX_MIGRATION_ROWS,
  REQUIRED_IMPORT_FIELDS,
  type CsvImportKind,
  type ImportAnalysis,
  type ImportFileLayout,
  type ImportMapping,
} from '@billjack/contracts';
import {
  decodeCsvBytes,
  detectCsvLayout,
  headerKey,
  parseCsvAmount,
  parseCsvDate,
  splitCsvTable,
  suggestFormats,
  type CsvRecord,
  type CsvTable,
} from '@billjack/domain';
import { createHash } from 'node:crypto';
import { fileUnreadable, mappingInvalid } from './errors.ts';

export const SAMPLE_ROWS = 5;

/** Header words (as `headerKey` writes them) that suggest a field – a proposal, never applied. */
const HEADER_HINTS: Record<CsvImportKind, Record<string, readonly string[]>> = {
  contacts: {
    number: ['kundennummer', 'kundennr', 'nummer', 'nr', 'customernumber', 'number'],
    organizationName: ['firma', 'organisation', 'unternehmen', 'company', 'organization'],
    name: ['name', 'kontakt', 'ansprechpartner'],
    firstName: ['vorname', 'firstname'],
    lastName: ['nachname', 'familienname', 'lastname'],
    street: ['strasse', 'straße', 'street', 'adresse'],
    zip: ['plz', 'postleitzahl', 'zip', 'zipcode'],
    city: ['ort', 'stadt', 'city'],
    country: ['land', 'country'],
    email: ['email', 'emailadresse', 'mail'],
    phone: ['telefon', 'tel', 'phone', 'telefonnummer'],
    vatId: ['ustid', 'ustidnr', 'umsatzsteuerid', 'vatid'],
    notes: ['notiz', 'notizen', 'bemerkung', 'notes'],
  },
  products: {
    number: ['artikelnummer', 'artikelnr', 'nummer', 'nr', 'sku', 'number'],
    name: ['name', 'bezeichnung', 'titel', 'artikel', 'produkt'],
    description: ['beschreibung', 'text', 'description'],
    unit: ['einheit', 'unit'],
    price: ['preis', 'verkaufspreis', 'vkpreis', 'price', 'netto', 'brutto'],
    kind: ['art', 'typ', 'type', 'kind'],
  },
  legacy_invoices: {
    number: ['rechnungsnummer', 'rechnungsnr', 'nummer', 'nr', 'number'],
    invoiceDate: ['rechnungsdatum', 'datum', 'date'],
    serviceDate: ['leistungsdatum', 'lieferdatum'],
    dueDate: ['faelligkeit', 'fälligkeit', 'faelligam', 'zahlungsziel', 'due'],
    gross: ['brutto', 'bruttobetrag', 'gesamt', 'summe', 'betrag', 'total', 'gross'],
    open: ['offen', 'offenerbetrag', 'restbetrag', 'open'],
    recipientName: ['kunde', 'kundenname', 'empfaenger', 'empfänger', 'customer', 'name'],
    customerNumber: ['kundennummer', 'kundennr', 'customernumber'],
    subject: ['betreff', 'titel', 'subject'],
    pdfName: ['pdf', 'dateiname', 'datei', 'file'],
  },
};

export const sha256Of = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex');

/** The file cut at its header: the lines between header and footer. */
export function readTable(bytes: Uint8Array, layout: ImportFileLayout): CsvTable {
  const text = decodeCsvBytes(bytes, layout.encoding);
  if (text === null) throw fileUnreadable('encoding');
  const split = splitCsvTable(text, layout);
  if (!split.ok) throw fileUnreadable('header_missing');
  const { table } = split;
  if (table.records.length === 0) throw fileUnreadable('empty');
  if (table.records.length > MAX_MIGRATION_ROWS) throw fileUnreadable('too_many_rows');
  return table;
}

/** A proposal for the layout and the mapping – the user confirms or changes it on screen. */
export function analyze(bytes: Uint8Array, kind: CsvImportKind): ImportAnalysis {
  const detected = detectCsvLayout(bytes);
  const layout: ImportFileLayout = {
    encoding: detected.encoding,
    delimiter: detected.delimiter,
    headerRow: detected.headerRow,
    footerRows: detected.footerRows,
  };
  const table = readTable(bytes, layout);
  const fields: Record<string, number[]> = {};
  table.header.forEach((cell, column) => {
    const key = headerKey(cell);
    for (const field of IMPORT_FIELDS[kind]) {
      if (fields[field] !== undefined) continue;
      if (HEADER_HINTS[kind][field]?.includes(key)) {
        fields[field] = [column];
        return;
      }
    }
  });
  const cellsOf = (field: string): string[] =>
    table.records.slice(0, 20).map((record) => record.fields[fields[field]?.[0] ?? -1] ?? '');
  const dateFields = ['invoiceDate', 'serviceDate', 'dueDate'].flatMap(cellsOf);
  const amountFields = ['gross', 'open', 'price'].flatMap(cellsOf);
  const formats = suggestFormats(dateFields, amountFields);
  return {
    sha256: sha256Of(bytes),
    layout,
    header: [...table.header],
    samples: table.records.slice(0, SAMPLE_ROWS).map((record) => [...record.fields]),
    rowCount: table.records.length,
    suggestion: { file: layout, ...formats, fields },
  };
}

/**
 * The mapping must name only fields of the kind, point only at columns the header has, and map
 * what the kind needs (`MIGRATION_MAPPING_INVALID` lists what is wrong).
 */
export function checkMapping(
  kind: CsvImportKind,
  mapping: ImportMapping,
  columnCount: number,
): void {
  const known: readonly string[] = IMPORT_FIELDS[kind];
  const problems = new Set<string>();
  for (const [field, columns] of Object.entries(mapping.fields)) {
    if (!known.includes(field) || columns.some((column) => column >= columnCount)) {
      problems.add(field);
    }
  }
  const mapped = (field: string): boolean => (mapping.fields[field]?.length ?? 0) > 0;
  for (const field of REQUIRED_IMPORT_FIELDS[kind]) {
    if (!mapped(field)) problems.add(field);
  }
  if (kind === 'contacts' && !['organizationName', 'name', 'lastName'].some(mapped)) {
    problems.add('name');
  }
  if (problems.size > 0) throw mappingInvalid([...problems].sort());
}

/** A field of one line: the mapped cells joined by a space, empty ones left out; `null` if none. */
export function cellOf(record: CsvRecord, mapping: ImportMapping, field: string): string | null {
  const columns = mapping.fields[field] ?? [];
  const parts = columns
    .map((column) => (record.fields[column] ?? '').trim())
    .filter((cell) => cell !== '');
  return parts.length === 0 ? null : parts.join(' ');
}

export const dateOf = (text: string, mapping: ImportMapping): string | null =>
  parseCsvDate(text, mapping.dateFormat);

export const amountOf = (text: string, mapping: ImportMapping): number | null =>
  parseCsvAmount(text, mapping.decimalSeparator);

/** A name as it is compared: NFC, lower case, spaces collapsed. */
export const normalizedName = (text: string): string =>
  text.normalize('NFC').toLowerCase().replace(/\s+/gu, ' ').trim();
