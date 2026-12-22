// The hits of the global search inside the command palette: one group per kind, found by the
// server. cmdk filters rows by the text on the client; a hit that the server found by similar
// spelling would be dropped there, so every row carries the query as a search word.
import { SEARCH_ENTITY_TYPES } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useApiClient } from '../../api/index.ts';
import { CommandGroup, CommandItem } from '../../ui/index.ts';
import { searchOptions, SEARCH_MIN_CHARS } from './api.ts';
import { detailOf, GROUPS, targetOf, type Target } from './hits.ts';
import { searchText } from './search.messages.ts';

const DEBOUNCE_MS = 200;

/** The query, but only once it has rested for a moment (the API is asked per pause, not per key). */
function useRested(value: string): string {
  const [rested, setRested] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setRested(value);
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [value]);
  return rested;
}

export type SearchResultGroupsProps = {
  /** What was typed into the palette. */
  query: string;
  /** Called with where the hit leads; the caller closes the palette and navigates. */
  onOpen: (target: Target) => void;
};

export function SearchResultGroups({ query, onOpen }: SearchResultGroupsProps) {
  const client = useApiClient();
  const text = query.trim();
  const rested = useRested(text);
  const search = useQuery(searchOptions(client, rested));
  if (text.length < SEARCH_MIN_CHARS || rested !== text) return null;
  if (search.isError) {
    return <p className="text-meta m-0 px-3 py-2 text-muted">{searchText('searchFailed')}</p>;
  }
  const items = search.data?.items ?? [];
  return (
    <>
      {SEARCH_ENTITY_TYPES.map((type) => {
        const hits = items.filter((hit) => hit.entityType === type);
        if (hits.length === 0) return null;
        const { heading, icon } = GROUPS[type];
        return (
          <CommandGroup key={type} heading={heading}>
            {hits.map((hit) => (
              <CommandItem
                key={`${hit.entityType}-${hit.entityId}`}
                id={`hit-${hit.entityType}-${hit.entityId}`}
                title={hit.title}
                detail={detailOf(hit)}
                icon={icon}
                keywords={[text]}
                onSelect={() => {
                  onOpen(targetOf(hit));
                }}
              />
            ))}
          </CommandGroup>
        );
      })}
    </>
  );
}
