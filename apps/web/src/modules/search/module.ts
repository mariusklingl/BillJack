// The web manifest of the search: it adds no page and no navigation entry. The hits live in the
// command palette (`SearchResultGroups`, mounted by the shell), the timeline and the document
// list on the detail pages of contacts, invoices and receipts.
import { defineModule } from '../kernel/public.ts';

export const searchModule = defineModule({ id: 'search' });
