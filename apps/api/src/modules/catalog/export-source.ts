// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const productsExportSource = defineExportSource({
  key: 'products',
  tables: [{ name: 'products', table: schema.products }],
});
