// The calls of the inbox settings: read, save, "jetzt abrufen". Answers are
// checked against the contract.
import {
  inboxFetchResponseSchema,
  inboxSettingsSchema,
  type InboxFetchStatus,
  type InboxSettings,
  type SaveInboxSettingsRequest,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../../api/index.ts';

export const INBOX_SETTINGS_KEY = ['inbox', 'settings'] as const;

export function inboxSettingsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: INBOX_SETTINGS_KEY,
    queryFn: async () => readJson(await client.api.v1.inbox.settings.$get(), inboxSettingsSchema),
  });
}

export function useSaveInboxSettings() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: SaveInboxSettingsRequest): Promise<InboxSettings> =>
      readJson(await client.api.v1.inbox.settings.$put({ json: body }), inboxSettingsSchema),
    onSuccess: (settings) => {
      queryClient.setQueryData(INBOX_SETTINGS_KEY, settings);
    },
  });
}

export function useFetchInbox() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<InboxFetchStatus> =>
      (await readJson(await client.api.v1.inbox.fetch.$post(), inboxFetchResponseSchema)).status,
    onSuccess: (status) => {
      queryClient.setQueryData(INBOX_SETTINGS_KEY, (current: InboxSettings | undefined) =>
        current ? { ...current, status } : current,
      );
    },
  });
}
