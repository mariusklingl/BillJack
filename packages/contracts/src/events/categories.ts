import { z } from 'zod';
import { idSchema } from '../common.ts';
import { defineEvent } from './define.ts';

// Events of the categories module. Favourites are personal marks and emit nothing.

export const CategoryCreated = defineEvent(
  'category.created',
  1,
  z.object({ categoryId: idSchema }),
);

export const CategoryUpdated = defineEvent(
  'category.updated',
  1,
  z.object({ categoryId: idSchema, fields: z.array(z.string()) }),
);

export const CategoryArchived = defineEvent(
  'category.archived',
  1,
  z.object({ categoryId: idSchema }),
);

export const CategoryUnarchived = defineEvent(
  'category.unarchived',
  1,
  z.object({ categoryId: idSchema }),
);
