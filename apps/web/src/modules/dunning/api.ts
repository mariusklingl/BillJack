// The calls of dunning: one function per route, answers checked against the contract.
import {
  contactSchema,
  dunningCandidateListSchema,
  dunningNoticeListSchema,
  dunningNoticeSchema,
  dunningSettingsSchema,
  type CreateDunningNoticeRequest,
  type DunningLevel,
  type DunningNotice,
  type DunningSettings,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const DUNNING_KEY = ['dunning'] as const;

export function dunningSettingsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...DUNNING_KEY, 'settings'] as const,
    queryFn: async (): Promise<DunningSettings> =>
      readJson(await client.api.v1.dunning.settings.$get(), dunningSettingsSchema),
  });
}

export function candidatesOptions(client: ApiClient, scope: 'due' | 'all') {
  return queryOptions({
    queryKey: [...DUNNING_KEY, 'candidates', scope] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.dunning.candidates.$get({ query: { scope } }),
        dunningCandidateListSchema,
      ),
  });
}

export function noticesOptions(client: ApiClient, invoiceId: string) {
  return queryOptions({
    queryKey: [...DUNNING_KEY, 'notices', invoiceId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.dunning.notices.$get({ query: { invoiceId } }),
        dunningNoticeListSchema,
      ),
  });
}

export function noticePdfPath(client: ApiClient, id: string): string {
  const url = client.api.v1.dunning.notices[':id'].pdf.$url({ param: { id }, query: {} });
  return `${url.pathname}${url.search}`;
}

export function useSaveDunningSettings() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (levels: DunningLevel[]): Promise<DunningSettings> =>
      readJson(
        await client.api.v1.dunning.settings.$put({ json: { levels } }),
        dunningSettingsSchema,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DUNNING_KEY }),
  });
}

export function useCreateNotice() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      body: CreateDunningNoticeRequest,
    ): Promise<{ notice: DunningNotice; created: boolean }> => {
      const response = await client.api.v1.dunning.notices.$post({ json: body });
      const created = response.status === 201;
      return { notice: await readJson(response, dunningNoticeSchema), created };
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: DUNNING_KEY }),
  });
}

/** After sending: the letters (sent mark) and the worklist. */
export function useRefreshDunning() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: DUNNING_KEY });
}

/** R-MAHN-01: whether the customer is a business – the flat fee of § 288 Abs. 5 BGB is for them. */
export function customerIsBusinessOptions(client: ApiClient, contactId: string) {
  return queryOptions({
    queryKey: [...DUNNING_KEY, 'customer-is-business', contactId] as const,
    queryFn: async () =>
      (
        await readJson(
          await client.api.v1.contacts[':id'].$get({ param: { id: contactId } }),
          contactSchema,
        )
      ).isBusiness,
    staleTime: 60_000,
  });
}
