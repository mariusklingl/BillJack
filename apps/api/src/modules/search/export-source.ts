// What the activities module hands to the export: the timeline entries. The
// search index (`search_documents`) is derived data and built again from the records: not exported.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const activitiesExportSource = defineExportSource({
  key: 'activities',
  tables: [{ name: 'activities', table: schema.activities }],
});
