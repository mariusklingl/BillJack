// The calls of the list "Eingang": one function per route, answers checked
// against the contract. Discarding reloads the list, the receipts and the worklist; confirming
// checked bank details reloads the list and the worklist.
import {
  inboxItemPageSchema,
  inboxItemResponseSchema,
  type InboxItem,
  type InboxItemView,
} from '@billjack/contracts';
import { infiniteQueryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const INBOX_KEY = ['inbox'] as const;
const PAGE_SIZE = 50;

export function itemsOptions(client: ApiClient, view: InboxItemView) {
  return infiniteQueryOptions({
    queryKey: [...INBOX_KEY, 'items', view] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.inbox.items.$get({
          query: {
            view,
            limit: String(PAGE_SIZE),
            ...(pageParam === undefined ? {} : { cursor: pageParam }),
          },
        }),
        inboxItemPageSchema,
      ),
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** The address of the stored original (relative: the cookie of the same origin travels with it). */
export function itemFilePath(client: ApiClient, id: string): string {
  const url = client.api.v1.inbox.items[':id'].file.$url({ param: { id }, query: {} });
  return `${url.pathname}${url.search}`;
}

/** "Bankverbindung geprüft": once per entry; reloads the list and the worklist. */
export function useConfirmBankDetails() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<InboxItem> =>
      (
        await readJson(
          await client.api.v1.inbox.items[':id']['confirm-bank-details'].$post({ param: { id } }),
          inboxItemResponseSchema,
        )
      ).item,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'work-items'] }),
      ]),
  });
}

export function useDismissItem() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<InboxItem> =>
      (
        await readJson(
          await client.api.v1.inbox.items[':id'].dismiss.$post({ param: { id } }),
          inboxItemResponseSchema,
        )
      ).item,
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: INBOX_KEY }),
        queryClient.invalidateQueries({ queryKey: ['receipts'] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard', 'work-items'] }),
      ]),
  });
}
