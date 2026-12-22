// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const receiptsExportSource = defineExportSource({
  key: 'receipts',
  tables: [
    {
      name: 'receipts',
      table: schema.receipts,
      year: { column: 'receipt_date' },
      files: ['file_id'],
    },
    {
      name: 'receipt_items',
      table: schema.receiptItems,
      year: { parent: 'receipts', column: 'receipt_id' },
    },
  ],
});
