// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const bankingExportSource = defineExportSource({
  key: 'bank',
  tables: [
    { name: 'payment_accounts', table: schema.paymentAccounts },
    { name: 'bank_import_mappings', table: schema.bankImportMappings },
    { name: 'bank_imports', table: schema.bankImports, files: ['file_id'] },
    { name: 'transactions', table: schema.transactions, year: { column: 'booking_date' } },
    { name: 'bank_coverage_confirmations', table: schema.bankCoverageConfirmations },
  ],
});
