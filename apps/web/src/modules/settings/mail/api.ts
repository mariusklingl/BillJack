// The calls of the mailbox settings (3.2): read, save, test. Answers are checked against the
// contract; a change refreshes the mailbox and the send dialogs.
import {
  mailAccountResponseSchema,
  mailAccountSchema,
  mailAccountTestResponseSchema,
  type MailAccount,
  type MailAccountTestResponse,
  type SaveMailAccountRequest,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../../api/index.ts';

export const MAIL_ACCOUNT_KEY = ['delivery', 'account'] as const;

export function mailAccountOptions(client: ApiClient) {
  return queryOptions({
    queryKey: MAIL_ACCOUNT_KEY,
    queryFn: async () =>
      readJson(await client.api.v1.delivery.account.$get(), mailAccountResponseSchema),
  });
}

export function useSaveMailAccount() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: SaveMailAccountRequest): Promise<MailAccount> =>
      readJson(await client.api.v1.delivery.account.$put({ json: body }), mailAccountSchema),
    onSuccess: (account) => {
      queryClient.setQueryData(MAIL_ACCOUNT_KEY, { account });
      return queryClient.invalidateQueries({ queryKey: ['delivery', 'compose'] });
    },
  });
}

export function useTestMailAccount() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<MailAccountTestResponse> =>
      readJson(await client.api.v1.delivery.account.test.$post(), mailAccountTestResponseSchema),
    onSuccess: (result) => {
      queryClient.setQueryData(MAIL_ACCOUNT_KEY, { account: result.account });
      return queryClient.invalidateQueries({ queryKey: ['delivery', 'compose'] });
    },
  });
}
