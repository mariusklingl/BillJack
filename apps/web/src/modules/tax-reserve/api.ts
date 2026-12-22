// The calls of the tax reserve: one function per route, answers checked
// against the contract. Saving the setting or a notice reloads the card and the worklist.
import {
  taxPrepaymentNoticeListSchema,
  taxPrepaymentNoticeSchema,
  taxReserveOverviewSchema,
  taxReserveSettingsSchema,
  type CreateTaxPrepaymentNoticeRequest,
  type SaveTaxReserveSettingsRequest,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const TAX_RESERVE_KEY = ['tax-reserve'] as const;
const SETTINGS_KEY = [...TAX_RESERVE_KEY, 'settings'] as const;
/** The worklist of the dashboard (its query key), which shows the prepayment dates. */
const WORK_ITEMS_KEY = ['dashboard', 'work-items'] as const;

export function reserveOverviewOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...TAX_RESERVE_KEY, 'overview'] as const,
    queryFn: async () =>
      readJson(await client.api.v1['tax-reserve'].$get(), taxReserveOverviewSchema),
  });
}

export function reserveSettingsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: SETTINGS_KEY,
    queryFn: async () =>
      readJson(await client.api.v1['tax-reserve'].settings.$get(), taxReserveSettingsSchema),
  });
}

export function noticesOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...TAX_RESERVE_KEY, 'notices'] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1['tax-reserve'].notices.$get({ query: {} }),
        taxPrepaymentNoticeListSchema,
      ),
  });
}

function useAfterChange() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: TAX_RESERVE_KEY }),
      queryClient.invalidateQueries({ queryKey: WORK_ITEMS_KEY }),
    ]);
}

export function useSaveReserveSettings() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const afterChange = useAfterChange();
  return useMutation({
    mutationFn: async (body: SaveTaxReserveSettingsRequest) =>
      readJson(
        await client.api.v1['tax-reserve'].settings.$put({ json: body }),
        taxReserveSettingsSchema,
      ),
    onSuccess: (settings) => {
      queryClient.setQueryData(SETTINGS_KEY, settings);
      return afterChange();
    },
  });
}

export function useCreateNotice() {
  const client = useApiClient();
  const afterChange = useAfterChange();
  return useMutation({
    mutationFn: async (body: CreateTaxPrepaymentNoticeRequest) =>
      readJson(
        await client.api.v1['tax-reserve'].notices.$post({ json: body }),
        taxPrepaymentNoticeSchema,
      ),
    onSuccess: afterChange,
  });
}
