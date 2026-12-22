// The calls of "API und Integrationen" (7.2): API tokens and webhooks. Answers are checked against
// the contract. A token or webhook secret comes back once, in the answer of its creation; it is
// handed to the page and never put into the query cache.
import type { createApiTokenRequestSchema, createWebhookRequestSchema } from '@billjack/contracts';
import {
  apiTokenListResponseSchema,
  apiTokenSchema,
  createApiTokenResponseSchema,
  webhookDeliveryListResponseSchema,
  webhookListResponseSchema,
  webhookSchema,
  webhookTestResponseSchema,
  webhookWithSecretResponseSchema,
  type WebhookWithSecretResponse,
} from '@billjack/contracts';
import type { z } from 'zod';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readEmpty, readJson, useApiClient, type ApiClient } from '../../../api/index.ts';

export const TOKENS_KEY = ['api-access', 'tokens'] as const;
export const WEBHOOKS_KEY = ['api-access', 'webhooks'] as const;
const deliveriesKey = (webhookId: string) => ['api-access', 'deliveries', webhookId] as const;

/** Complete bodies, as the routes receive them after validation (defaults filled in). */
type CreateTokenBody = z.output<typeof createApiTokenRequestSchema>;
type CreateWebhookBody = z.output<typeof createWebhookRequestSchema>;

const access = (client: ApiClient) => client.api.v1['api-access'];

export const tokensOptions = (client: ApiClient) =>
  queryOptions({
    queryKey: TOKENS_KEY,
    queryFn: async () => readJson(await access(client).tokens.$get(), apiTokenListResponseSchema),
  });

export const webhooksOptions = (client: ApiClient) =>
  queryOptions({
    queryKey: WEBHOOKS_KEY,
    queryFn: async () => readJson(await access(client).webhooks.$get(), webhookListResponseSchema),
  });

export const deliveriesOptions = (client: ApiClient, webhookId: string) =>
  queryOptions({
    queryKey: deliveriesKey(webhookId),
    queryFn: async () =>
      readJson(
        await access(client).webhooks[':id'].deliveries.$get({
          param: { id: webhookId },
          query: { limit: '50' },
        }),
        webhookDeliveryListResponseSchema,
      ),
  });

export function useCreateToken() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateTokenBody) =>
      readJson(await access(client).tokens.$post({ json: body }), createApiTokenResponseSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

export function useRevokeToken() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      readJson(await access(client).tokens[':id'].revoke.$post({ param: { id } }), apiTokenSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: TOKENS_KEY }),
  });
}

export function useCreateWebhook() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateWebhookBody) =>
      readJson(
        await access(client).webhooks.$post({ json: body }),
        webhookWithSecretResponseSchema,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: WEBHOOKS_KEY }),
  });
}

export type WebhookAction = 'pause' | 'resume' | 'test' | 'delete' | 'rotate';

/** The actions on one webhook; `rotate` answers with the new secret. */
export function useWebhookAction() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      action,
    }: {
      id: string;
      action: WebhookAction;
    }): Promise<{ rotated?: WebhookWithSecretResponse }> => {
      const hook = access(client).webhooks[':id'];
      const param = { param: { id } };
      switch (action) {
        case 'pause':
          await readJson(await hook.pause.$post(param), webhookSchema);
          return {};
        case 'resume':
          await readJson(await hook.resume.$post(param), webhookSchema);
          return {};
        case 'test':
          await readJson(await hook.test.$post(param), webhookTestResponseSchema);
          return {};
        case 'delete':
          await readEmpty(await hook.$delete(param));
          return {};
        case 'rotate':
          return {
            rotated: await readJson(
              await hook['rotate-secret'].$post(param),
              webhookWithSecretResponseSchema,
            ),
          };
      }
    },
    onSuccess: (_result, { id }) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: WEBHOOKS_KEY }),
        queryClient.invalidateQueries({ queryKey: deliveriesKey(id) }),
      ]),
  });
}
