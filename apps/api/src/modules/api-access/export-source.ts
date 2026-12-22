// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const apiAccessExportSource = defineExportSource({
  key: 'api-access',
  tables: [
    { name: 'webhooks', table: schema.webhooks, omit: ['secret_enc', 'secret_key_version'] },
  ],
});
