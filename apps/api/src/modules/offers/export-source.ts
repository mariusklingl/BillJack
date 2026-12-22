// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const offersExportSource = defineExportSource({
  key: 'offers',
  tables: [
    { name: 'offers', table: schema.offers, files: ['pdf_file_id'] },
    { name: 'offer_items', table: schema.offerItems },
  ],
});
