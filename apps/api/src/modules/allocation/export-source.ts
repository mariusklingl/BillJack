// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const allocationExportSource = defineExportSource({
  key: 'allocation',
  tables: [
    { name: 'allocation_rules', table: schema.allocationRules },
    { name: 'suggestions', table: schema.suggestions },
    { name: 'allocations', table: schema.allocations, year: { column: 'recognized_on' } },
    { name: 'period_locks', table: schema.periodLocks, orderBy: ['tax_year'] },
  ],
});
