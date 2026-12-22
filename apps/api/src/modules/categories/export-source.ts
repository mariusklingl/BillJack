// What this module hands to the export: its tables, without anything secret.
import { schema } from '@billjack/db';
import { defineExportSource } from '../../kernel/index.ts';

export const categoriesExportSource = defineExportSource({
  key: 'categories',
  tables: [
    { name: 'categories', table: schema.categories },
    {
      name: 'category_favorites',
      table: schema.categoryFavorites,
      orderBy: ['user_id', 'category_id'],
    },
  ],
});
