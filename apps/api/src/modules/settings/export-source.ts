// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const settingsExportSource = defineExportSource({
  key: 'settings',
  tables: [
    { name: 'units', table: schema.units },
    {
      name: 'company_profile',
      table: schema.companyProfile,
      orderBy: ['workspace_id'],
      files: ['logo_file_id'],
    },
    { name: 'company_bank_details', table: schema.companyBankDetails },
    { name: 'layout_settings', table: schema.layoutSettings, orderBy: ['workspace_id'] },
    { name: 'text_templates', table: schema.textTemplates },
    { name: 'settings_changes', table: schema.settingsChanges },
    { name: 'tax_status_periods', table: schema.taxStatusPeriods },
  ],
});
