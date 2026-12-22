// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const taxReserveExportSource = defineExportSource({
  key: 'tax-reserve',
  tables: [
    { name: 'tax_reserve_settings', table: schema.taxReserveSettings },
    { name: 'tax_prepayment_notices', table: schema.taxPrepaymentNotices },
  ],
});
