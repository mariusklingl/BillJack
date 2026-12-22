import { defineExportSource } from '../../kernel/index.ts';
import { schema } from '@billjack/db';

// What the data takeover recorded: kind, counts and the report of the lines (no cell content).
export const migrationExportSource = defineExportSource({
  key: 'migration',
  tables: [{ name: 'import_runs', table: schema.importRuns }],
});
