// The calls of the AI settings: read, save, store and remove the key, test the
// connection. Answers are checked against the contract; the key is only ever sent.
import {
  aiConnectionTestResponseSchema,
  aiSettingsSchema,
  type AiConnectionTestResponse,
  type AiSettings,
  type SaveAiSettingsRequest,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../../api/index.ts';

export const AI_SETTINGS_KEY = ['ai', 'settings'] as const;

export function aiSettingsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: AI_SETTINGS_KEY,
    queryFn: async () => readJson(await client.api.v1.ai.settings.$get(), aiSettingsSchema),
  });
}

/** Every change answers the settings; the cached ones are replaced, the receipt slots reloaded. */
function useSettingsMutation<Input>(call: (client: ApiClient, input: Input) => Promise<Response>) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: Input): Promise<AiSettings> =>
      readJson(await call(client, input), aiSettingsSchema),
    onSuccess: (settings) => {
      queryClient.setQueryData(AI_SETTINGS_KEY, settings);
      return queryClient.invalidateQueries({ queryKey: ['ai', 'receipt'] });
    },
  });
}

export const useSaveAiSettings = () =>
  useSettingsMutation((client, body: SaveAiSettingsRequest) =>
    client.api.v1.ai.settings.$put({ json: body }),
  );

export const useSetAiKey = () =>
  useSettingsMutation((client, apiKey: string) =>
    client.api.v1.ai.settings.key.$put({ json: { apiKey } }),
  );

export const useRemoveAiKey = () =>
  useSettingsMutation((client, _input: undefined) => client.api.v1.ai.settings.key.$delete());

export function useTestAiConnection() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<AiConnectionTestResponse> =>
      readJson(await client.api.v1.ai.settings.test.$post(), aiConnectionTestResponseSchema),
    onSuccess: (result) => {
      queryClient.setQueryData(AI_SETTINGS_KEY, result.settings);
    },
  });
}
