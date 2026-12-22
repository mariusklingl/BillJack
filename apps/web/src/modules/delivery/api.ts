// The calls of the delivery module: one function per route, answers checked against the
// contract. The dialog and the log use the hooks below; sending refreshes the log.
import {
  mailComposeSchema,
  mailMessageListResponseSchema,
  mailMessageSchema,
  type MailEntity,
  type MailMessage,
  type sendDocumentRequestSchema,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import type { z } from 'zod';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

/** The request with every list filled in (what the form produces). */
export type SendBody = z.output<typeof sendDocumentRequestSchema>;

export const DELIVERY_KEY = ['delivery'] as const;

const messagesKey = (entity: MailEntity) =>
  [...DELIVERY_KEY, 'messages', entity.type, entity.id] as const;

/** What the send dialog starts with (template, recipients, attachment, blockers). */
export function composeOptions(client: ApiClient, entity: MailEntity) {
  return queryOptions({
    queryKey: [...DELIVERY_KEY, 'compose', entity.type, entity.id] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.delivery.compose.$get({
          query: { entityType: entity.type, entityId: entity.id },
        }),
        mailComposeSchema,
      ),
    // The dialog shows what is true when it opens.
    staleTime: 0,
  });
}

/** The delivery log of a document, newest first. */
export function messagesOptions(client: ApiClient, entity: MailEntity) {
  return queryOptions({
    queryKey: messagesKey(entity),
    queryFn: async () =>
      readJson(
        await client.api.v1.delivery.messages.$get({
          query: { entityType: entity.type, entityId: entity.id },
        }),
        mailMessageListResponseSchema,
      ),
    // While a message is on its way, look again now and then.
    refetchInterval: (query) =>
      query.state.data?.items.some((message) => message.status === 'queued') ? 15_000 : false,
  });
}

export function useSendDocument(entity: MailEntity) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: SendBody): Promise<MailMessage> =>
      readJson(await client.api.v1.delivery.messages.$post({ json: body }), mailMessageSchema),
    // The document itself changes too (first sending): its page refreshes on `onSent`.
    onSuccess: () => queryClient.invalidateQueries({ queryKey: messagesKey(entity) }),
  });
}

export function useResendMessage(entity: MailEntity) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (messageId: string): Promise<MailMessage> =>
      readJson(
        await client.api.v1.delivery.messages[':id'].resend.$post({ param: { id: messageId } }),
        mailMessageSchema,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: messagesKey(entity) }),
  });
}
