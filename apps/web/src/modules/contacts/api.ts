// The calls of the contacts module: one function per route, answers checked against the
// contract. Pages use the hooks below; a change invalidates what it touches.
import {
  contactListResponseSchema,
  contactSchema,
  type Contact,
  type ContactListQuery,
  type CreateContactRequest,
  type UpdateContactRequest,
} from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useApiClient, readJson, type ApiClient } from '../../api/index.ts';

export const CONTACTS_KEY = ['contacts'] as const;

export type ListParams = Pick<ContactListQuery, 'q' | 'role' | 'kind' | 'archived' | 'sort'>;

const queryOf = (params: ListParams, cursor: string | undefined, limit: number) => ({
  limit: String(limit),
  archived: params.archived ?? 'exclude',
  sort: params.sort ?? 'name',
  ...(params.q ? { q: params.q } : {}),
  ...(params.role ? { role: params.role } : {}),
  ...(params.kind ? { kind: params.kind } : {}),
  ...(cursor ? { cursor } : {}),
});

export function contactListOptions(client: ApiClient, params: ListParams, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...CONTACTS_KEY, 'list', params, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.contacts.$get({ query: queryOf(params, pageParam, limit) }),
        contactListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function contactOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...CONTACTS_KEY, 'detail', id] as const,
    queryFn: async (): Promise<Contact> =>
      readJson(await client.api.v1.contacts[':id'].$get({ param: { id } }), contactSchema),
  });
}

/** Organizations that match the text, for the field "Organisation" of a person. */
export function organizationSearchOptions(client: ApiClient, text: string) {
  return queryOptions({
    queryKey: [...CONTACTS_KEY, 'organizations', text] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.contacts.$get({
          query: {
            kind: 'organization',
            limit: '20',
            archived: 'exclude',
            sort: 'name',
            ...(text ? { q: text } : {}),
          },
        }),
        contactListResponseSchema,
      ),
  });
}

export function useSaveContact(contactId: string | null) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateContactRequest & UpdateContactRequest): Promise<Contact> =>
      contactId === null
        ? readJson(await client.api.v1.contacts.$post({ json: body }), contactSchema)
        : readJson(
            await client.api.v1.contacts[':id'].$patch({ param: { id: contactId }, json: body }),
            contactSchema,
          ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CONTACTS_KEY });
    },
  });
}

export function useArchiveContact(contactId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (archive: boolean): Promise<Contact> => {
      const route = client.api.v1.contacts[':id'];
      const response = archive
        ? await route.archive.$post({ param: { id: contactId } })
        : await route.unarchive.$post({ param: { id: contactId } });
      return readJson(response, contactSchema);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: CONTACTS_KEY });
    },
  });
}
