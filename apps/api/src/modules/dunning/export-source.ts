// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const dunningExportSource = defineExportSource({
  key: 'dunning',
  tables: [
    { name: 'dunning_levels', table: schema.dunningLevels },
    {
      name: 'dunning_notices',
      table: schema.dunningNotices,
      year: { column: 'notice_date' },
      files: ['pdf_file_id'],
    },
  ],
});
