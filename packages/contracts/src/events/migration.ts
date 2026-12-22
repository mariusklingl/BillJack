import { z } from 'zod';
import { idSchema } from '../common.ts';
import { importKindSchema } from '../migration.ts';
import { defineEvent } from './define.ts';

// Events of the migration module. Only IDs, the kind and counts – never a
// name, a number or a line of the file.

export const ImportFinished = defineEvent(
  'migration.import_finished',
  1,
  z.object({
    runId: idSchema,
    kind: importKindSchema,
    created: z.number().int(),
    duplicates: z.number().int(),
    invalid: z.number().int(),
  }),
);
