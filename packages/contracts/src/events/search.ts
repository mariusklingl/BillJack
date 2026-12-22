import { z } from 'zod';
import { defineEvent } from './define.ts';

// Events of the search module. The index follows the events of the other
// modules without raising any of its own; only a rebuild by a person is recorded.

/** The index of the workspace was built again from the modules. */
export const SearchIndexRebuilt = defineEvent(
  'search.index_rebuilt',
  1,
  z.object({ documents: z.number().int().min(0) }),
);
