// The suggestions of the bank lines in the queue. Both are cached; a write invalidates them.
// CONTRACT-GAP: no route lists all open suggestions, so every open line asks for its own; and a
// suggestion carries no document number or name, so the candidates of the same line (one more
// call per line) supply them. One list route with the labels would replace both loops.
import type { MatchCandidate, Suggestion, Transaction } from '@billjack/contracts';
import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApiClient } from '../../api/index.ts';
import { candidatesOptions, suggestionsOptions } from './api.ts';
import { EMPTY_LOOKUP, lookupOf, type Lookup } from './view.ts';
import type { Category } from '@billjack/contracts';

export type RowSuggestions = {
  /** `undefined` while loading. */
  readonly suggestions: readonly Suggestion[] | undefined;
  readonly failed: boolean;
  readonly lookup: Lookup;
};

const NONE: RowSuggestions = { suggestions: undefined, failed: false, lookup: EMPTY_LOOKUP };

/** A line takes part while there is something open on it. */
export const takesSuggestions = (line: Transaction): boolean =>
  line.state === 'open' || line.state === 'partial';

export function useRowSuggestions(
  lines: readonly Transaction[],
  categories: readonly Category[],
  enabled: boolean,
): ReadonlyMap<string, RowSuggestions> {
  const client = useApiClient();
  const rows = useMemo(() => lines.filter(takesSuggestions), [lines]);
  const suggestionQueries = useQueries({
    queries: rows.map((line) => ({ ...suggestionsOptions(client, line.id), enabled })),
  });
  const needsCandidates = rows.map((_, index) =>
    (suggestionQueries[index]?.data?.items ?? []).some(
      (suggestion) => suggestion.status === 'open' && suggestion.proposal.kind === 'match',
    ),
  );
  const candidateQueries = useQueries({
    queries: rows.map((line, index) => ({
      ...candidatesOptions(client, line.id, ''),
      enabled: enabled && needsCandidates[index] === true,
    })),
  });

  // The queries return a new array every render; a key built from their data keeps this stable.
  const signature = suggestionQueries
    .map(
      (query, index) =>
        `${String(query.dataUpdatedAt)}:${String(candidateQueries[index]?.dataUpdatedAt ?? 0)}:${String(query.isError)}`,
    )
    .join('|');
  return useMemo(() => {
    const map = new Map<string, RowSuggestions>();
    rows.forEach((line, index) => {
      const query = suggestionQueries[index];
      if (!query) return;
      const candidates: readonly MatchCandidate[] = candidateQueries[index]?.data?.items ?? [];
      map.set(line.id, {
        suggestions: query.data?.items,
        failed: query.isError,
        lookup: lookupOf(candidates, categories),
      });
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `signature` stands for the query results
  }, [rows, categories, signature]);
}

export const rowSuggestionsOf = (
  map: ReadonlyMap<string, RowSuggestions>,
  id: string,
): RowSuggestions => map.get(id) ?? NONE;
