// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const invoicesExportSource = defineExportSource({
  key: 'invoices',
  tables: [
    {
      name: 'invoices',
      table: schema.invoices,
      year: { column: 'invoice_date' },
      files: ['pdf_file_id'],
    },
    {
      name: 'invoice_items',
      table: schema.invoiceItems,
      year: { parent: 'invoices', column: 'invoice_id' },
    },
    {
      name: 'invoice_e_invoices',
      table: schema.invoiceEInvoices,
      year: { parent: 'invoices', column: 'invoice_id' },
      files: ['file_id'],
    },
  ],
});
