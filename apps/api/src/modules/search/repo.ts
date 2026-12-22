// The only place with queries on `search_documents`. Every query starts with the workspace.
import {
  SEARCH_ENTITY_TYPES,
  SEARCH_MAX_HITS_PER_TYPE,
  type SearchEntityType,
  type SearchHit,
} from '@billjack/contracts';
import { searchWords } from '@billjack/domain';
import { schema } from '@billjack/db';
import { and, count, eq, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Ctx } from '../../kernel/index.ts';
import type { IndexDocument } from './documents.ts';

const { searchDocuments } = schema;

export async function upsertDocument(ctx: Ctx, doc: IndexDocument): Promise<void> {
  const values = {
    title: doc.title,
    subtitle: doc.subtitle,
    documentDate: doc.documentDate,
    amountCents: doc.amountCents,
    status: doc.status,
    searchText: doc.searchText,
  };
  await ctx.db
    .insert(searchDocuments)
    .values({
      workspaceId: ctx.workspaceId,
      entityType: doc.entityType,
      entityId: doc.entityId,
      ...values,
    })
    .onConflictDoUpdate({
      target: [searchDocuments.workspaceId, searchDocuments.entityType, searchDocuments.entityId],
      set: { ...values, updatedAt: ctx.clock.now() },
    });
}

/** Takes a record out of the index – under both invoice kinds, as it never changes kind. */
export async function removeDocument(
  ctx: Ctx,
  entityTypes: readonly SearchEntityType[],
  entityId: string,
): Promise<void> {
  for (const entityType of entityTypes) {
    await ctx.db
      .delete(searchDocuments)
      .where(
        and(
          eq(searchDocuments.workspaceId, ctx.workspaceId),
          eq(searchDocuments.entityType, entityType),
          eq(searchDocuments.entityId, entityId),
        ),
      );
  }
}

export async function clearWorkspace(ctx: Ctx): Promise<void> {
  await ctx.db.delete(searchDocuments).where(eq(searchDocuments.workspaceId, ctx.workspaceId));
}

export async function countDocuments(ctx: Ctx): Promise<number> {
  const [row] = await ctx.db
    .select({ total: count() })
    .from(searchDocuments)
    .where(eq(searchDocuments.workspaceId, ctx.workspaceId));
  return row?.total ?? 0;
}

// ── the query ───────────────────────────────────────────────────────────────────────────────

const MAX_WORDS = 6;
const MAX_WORD_LENGTH = 50;
/** A word needs this many characters and a letter before a similar spelling counts (typos). */
const FUZZY_MIN_LENGTH = 4;
const FUZZY_THRESHOLD = 0.5;

/** `\`, `%` and `_` of a user's text are text, not pattern characters. */
const likeEscape = (text: string): string => text.replace(/[\\%_]/g, '\\$&');
const contains = (text: string): string => `%${likeEscape(text)}%`;
const startsWith = (text: string): string => `${likeEscape(text)}%`;
const hasLetter = (text: string): boolean => /\p{L}/u.test(text);

/**
 * The best hits of every kind, at most `SEARCH_MAX_HITS_PER_TYPE` each. A record matches when the
 * full-text search finds the query or when every word of the query occurs in it – as a part of a
 * word (`677` in `RE-2027-0677`) or, for words of four characters and more, in a similar spelling.
 * The text is only ever a parameter; `\`, `%` and `_` are escaped, the full-text query comes from
 * `websearch_to_tsquery`, which accepts any input. The workspace is the first condition.
 */
export async function searchDocumentsOf(ctx: Ctx, query: string): Promise<SearchHit[]> {
  const lowered = query.toLowerCase().trim();
  const words = searchWords(lowered)
    .slice(0, MAX_WORDS)
    .map((word) => word.slice(0, MAX_WORD_LENGTH));
  if (words.length === 0) return [];

  const text = searchDocuments.searchText;
  const tsQuery = sql`websearch_to_tsquery('german'::regconfig, ${lowered})`;
  const wordMatches: SQL[] = words.map((word) => {
    const part = sql`${text} like ${contains(word)} escape '\\'`;
    return word.length >= FUZZY_MIN_LENGTH && hasLetter(word)
      ? sql`(${part} or word_similarity(${word}, ${text}) >= ${FUZZY_THRESHOLD})`
      : sql`(${part})`;
  });
  const matches = or(sql`${searchDocuments.searchVector} @@ ${tsQuery}`, and(...wordMatches));

  const score = sql<number>`(
    case
      when lower(${searchDocuments.title}) = ${lowered} then 3.0
      when lower(${searchDocuments.title}) like ${startsWith(lowered)} escape '\\' then 2.0
      when ${text} like ${contains(lowered)} escape '\\' then 1.0
      else 0.0
    end
    + word_similarity(${lowered}, ${text})::float8
    + ts_rank(${searchDocuments.searchVector}, ${tsQuery})::float8
  )`;

  const ranked = ctx.db
    .select({
      entityType: searchDocuments.entityType,
      entityId: searchDocuments.entityId,
      title: searchDocuments.title,
      subtitle: searchDocuments.subtitle,
      documentDate: searchDocuments.documentDate,
      amountCents: searchDocuments.amountCents,
      status: searchDocuments.status,
      score: score.as('score'),
      position: sql<number>`row_number() over (
        partition by ${searchDocuments.entityType}
        order by ${score} desc, ${searchDocuments.documentDate} desc nulls last, ${searchDocuments.id}
      )`.as('position'),
    })
    .from(searchDocuments)
    .where(and(eq(searchDocuments.workspaceId, ctx.workspaceId), matches))
    .as('ranked');

  const rows = await ctx.db
    .select()
    .from(ranked)
    .where(lte(ranked.position, SEARCH_MAX_HITS_PER_TYPE));
  const kindOrder = (type: SearchEntityType): number => SEARCH_ENTITY_TYPES.indexOf(type);
  return rows
    .sort((a, b) => kindOrder(a.entityType) - kindOrder(b.entityType) || b.score - a.score)
    .map((row) => ({
      entityType: row.entityType,
      entityId: row.entityId,
      title: row.title,
      subtitle: row.subtitle,
      date: row.documentDate,
      amountCents: row.amountCents,
      status: row.status,
    }));
}
