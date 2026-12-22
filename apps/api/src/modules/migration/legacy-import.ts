// The list of old invoices from a CSV file (MIG-04): every line is read and checked here, the
// invoices themselves come one by one with their original PDF (`POST /migration/legacy-invoices`).
// A line is a duplicate when an invoice of that number exists (or appeared earlier in the file).
import type { ImportMapping, LegacyInvoiceRow } from '@billjack/contracts';
import type { CsvRecord } from '@billjack/domain';
import { amountOf, cellOf, dateOf } from './csv-table.ts';
import { create, duplicate, invalid, type Planned } from './rows.ts';

const MAX_NUMBER_LENGTH = 40;

export function planLegacy(
  records: readonly CsvRecord[],
  mapping: ImportMapping,
  numberExists: ReadonlySet<string>,
): Planned<LegacyInvoiceRow>[] {
  const seen = new Set<string>();
  const planned: Planned<LegacyInvoiceRow>[] = [];
  for (const record of records) {
    const text = (field: string): string | null => cellOf(record, mapping, field);
    const number = text('number');
    if (number === null || number.length > MAX_NUMBER_LENGTH) {
      planned.push({ line: record.line, result: invalid('number_invalid') });
      continue;
    }
    const invoiceText = text('invoiceDate');
    const invoiceDate = invoiceText === null ? null : dateOf(invoiceText, mapping);
    const serviceText = text('serviceDate');
    const dueText = text('dueDate');
    const serviceDate = serviceText === null ? null : dateOf(serviceText, mapping);
    const dueDate = dueText === null ? null : dateOf(dueText, mapping);
    if (
      invoiceDate === null ||
      (serviceText !== null && serviceDate === null) ||
      (dueText !== null && dueDate === null)
    ) {
      planned.push({ line: record.line, result: invalid('date_invalid') });
      continue;
    }
    const grossText = text('gross');
    const openText = text('open');
    const grossCents = grossText === null ? null : amountOf(grossText, mapping);
    const openCents = openText === null ? null : amountOf(openText, mapping);
    if (grossCents === null || grossCents < 0 || openCents === null || openCents < 0) {
      planned.push({ line: record.line, result: invalid('amount_invalid') });
      continue;
    }
    if (openCents > grossCents) {
      planned.push({ line: record.line, result: invalid('open_exceeds_gross') });
      continue;
    }
    const recipientName = text('recipientName');
    if (recipientName === null || recipientName.length > 200) {
      planned.push({ line: record.line, result: invalid('name_missing') });
      continue;
    }
    if (seen.has(number)) {
      planned.push({ line: record.line, result: duplicate('duplicate_in_file') });
      continue;
    }
    seen.add(number);
    if (numberExists.has(number)) {
      planned.push({ line: record.line, result: duplicate('number_exists') });
      continue;
    }
    planned.push({
      line: record.line,
      result: create(),
      row: {
        line: record.line,
        number,
        invoiceDate,
        serviceDate,
        dueDate,
        grossCents,
        openCents,
        recipientName,
        customerNumber: text('customerNumber'),
        subject: text('subject'),
        pdfName: text('pdfName'),
      },
    });
  }
  return planned;
}
