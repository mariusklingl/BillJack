import {
  searchEvents,
  searchResponseSchema,
  type SearchRebuildResponse,
  type SearchResponse,
} from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import { rebuildIndex } from './indexer.ts';
import * as repo from './repo.ts';

/** `GET /search?q=` – the hits of every kind in this workspace. */
export async function search(ctx: Ctx, query: string): Promise<SearchResponse> {
  return searchResponseSchema.parse({ items: await repo.searchDocumentsOf(ctx, query) });
}

/** `POST /search/rebuild` – a person asked for it; recorded in the audit log. */
export async function rebuildByPerson(ctx: Ctx): Promise<SearchRebuildResponse> {
  const documents = await rebuildIndex(ctx);
  await ctx.emit(
    searchEvents.SearchIndexRebuilt,
    { documents },
    { entity: { type: 'workspace', id: ctx.workspaceId }, summary: 'Suchindex neu aufgebaut' },
  );
  return { documents };
}
