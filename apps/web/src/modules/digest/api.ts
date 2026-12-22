// The calls of the weekly brief: read and save the own setting, ask for a probe mail. Answers are
// checked against the contract.
import {
  digestProbeResponseSchema,
  digestSettingsSchema,
  type DigestProbeResponse,
  type DigestSettings,
  type DigestSettingsInput,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const DIGEST_SETTINGS_KEY = ['digest', 'settings'] as const;

export function digestSettingsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: DIGEST_SETTINGS_KEY,
    queryFn: async () => readJson(await client.api.v1.digest.settings.$get(), digestSettingsSchema),
  });
}

export function useSaveDigestSettings() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: DigestSettingsInput): Promise<DigestSettings> =>
      readJson(await client.api.v1.digest.settings.$put({ json: body }), digestSettingsSchema),
    onSuccess: (settings) => {
      queryClient.setQueryData(DIGEST_SETTINGS_KEY, settings);
    },
  });
}

export function useSendDigestProbe() {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (): Promise<DigestProbeResponse> =>
      readJson(await client.api.v1.digest.probe.$post(), digestProbeResponseSchema),
  });
}
