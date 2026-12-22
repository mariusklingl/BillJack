// Customers for the filter and the facts: found over the HTTP routes of the contacts module (the
// contract is the border between modules).
import { contactListResponseSchema, contactSchema } from '@billjack/contracts';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';
import { RECURRING_KEY } from './api.ts';

export function contactNameOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...RECURRING_KEY, 'contact-name', id] as const,
    queryFn: async () =>
      (await readJson(await client.api.v1.contacts[':id'].$get({ param: { id } }), contactSchema))
        .displayName,
  });
}

function contactSearchOptions(client: ApiClient, text: string) {
  return queryOptions({
    queryKey: [...RECURRING_KEY, 'contact-search', text] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.contacts.$get({
          query: { limit: '20', archived: 'exclude', sort: 'name', ...(text ? { q: text } : {}) },
        }),
        contactListResponseSchema,
      ),
  });
}

/** Options for a customer combobox: the hits for `text`, and the chosen one even when not a hit. */
export function useContactOptions(text: string, chosenId: string) {
  const client = useApiClient();
  const found = useQuery(contactSearchOptions(client, text));
  const chosen = useQuery({ ...contactNameOptions(client, chosenId), enabled: chosenId !== '' });
  const hits = (found.data?.items ?? []).map((contact) => ({
    value: contact.id,
    label: contact.displayName,
    ...(contact.number ? { meta: contact.number } : {}),
  }));
  const options =
    chosenId !== '' && !hits.some((option) => option.value === chosenId)
      ? [{ value: chosenId, label: chosen.data ?? '…' }, ...hits]
      : hits;
  return { options, loading: found.isFetching };
}
