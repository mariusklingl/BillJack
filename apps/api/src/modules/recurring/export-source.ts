// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const recurringExportSource = defineExportSource({
  key: 'recurring',
  tables: [
    { name: 'recurring_templates', table: schema.recurringTemplates },
    { name: 'recurring_runs', table: schema.recurringRuns },
  ],
});
