// The calls of the AI module for receipts: the state of the suggestion slot, reading again,
// accepting and rejecting. Answers are checked against the contract.
import {
  aiDecisionResponseSchema,
  aiReceiptStateSchema,
  type AiDecisionResponse,
  type AiReceiptState,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const AI_KEY = ['ai'] as const;

export const receiptStateKey = (receiptId: string) => [...AI_KEY, 'receipt', receiptId] as const;

export function receiptStateOptions(client: ApiClient, receiptId: string) {
  return queryOptions({
    queryKey: receiptStateKey(receiptId),
    queryFn: async () =>
      readJson(
        await client.api.v1.ai.receipts[':id'].$get({ param: { id: receiptId } }),
        aiReceiptStateSchema,
      ),
  });
}

export function useReadReceipt(receiptId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<AiReceiptState> =>
      readJson(
        await client.api.v1.ai.receipts[':id'].extract.$post({ param: { id: receiptId } }),
        aiReceiptStateSchema,
      ),
    onSuccess: (state) => {
      queryClient.setQueryData(receiptStateKey(receiptId), state);
    },
  });
}

export function useDecideSuggestion(receiptId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      suggestionId: string;
      decision: 'accept' | 'reject';
      revision?: number;
    }): Promise<AiDecisionResponse> => {
      const param = { id: input.suggestionId };
      const response =
        input.decision === 'accept'
          ? await client.api.v1.ai.suggestions[':id'].accept.$post({
              param,
              json: input.revision === undefined ? {} : { revision: input.revision },
            })
          : await client.api.v1.ai.suggestions[':id'].reject.$post({ param });
      return readJson(response, aiDecisionResponseSchema);
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: receiptStateKey(receiptId) }),
  });
}
