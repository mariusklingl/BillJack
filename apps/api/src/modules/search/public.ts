// What other modules may use from search: the same query as `GET /search`.
import type { SearchResponse } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { search } from './service.ts';

/** The hits of every kind for a query (2 to 100 characters), at most 20 per kind. */
export function searchAll(ctx: Ctx, query: string): Promise<SearchResponse> {
  return search(ctx, query);
}
