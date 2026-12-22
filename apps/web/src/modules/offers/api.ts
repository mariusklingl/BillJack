// The calls of the offers module: one function per route, answers checked against the contract.
// Pages use the hooks below; a change invalidates what it touches.
import {
  convertOfferResponseSchema,
  offerCheckFindingSchema,
  offerCheckResponseSchema,
  offerListResponseSchema,
  offerSchema,
  offerSummarySchema,
  type ConvertOfferResponse,
  type Offer,
  type OfferCheck,
  type OfferCheckFinding,
  type OfferDraftContent,
  type OfferListTab,
} from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const OFFERS_KEY = ['offers'] as const;

export type ListFilters = { readonly tab: OfferListTab; readonly q: string };

export function offerListOptions(client: ApiClient, filters: ListFilters, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...OFFERS_KEY, 'list', filters, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.offers.$get({
          query: {
            limit: String(limit),
            tab: filters.tab,
            ...(filters.q ? { q: filters.q } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        offerListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** The numbers at the tabs, for the same search (the tab itself does not narrow them). */
export function offerSummaryOptions(client: ApiClient, q: string) {
  return queryOptions({
    queryKey: [...OFFERS_KEY, 'summary', q] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.offers.summary.$get({ query: q ? { q } : {} }),
        offerSummarySchema,
      ),
  });
}

export function offerOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...OFFERS_KEY, 'detail', id] as const,
    queryFn: async (): Promise<Offer> =>
      readJson(await client.api.v1.offers[':id'].$get({ param: { id } }), offerSchema),
  });
}

/** `GET /:id/check`: reads the draft as it is stored; never cached. */
export async function fetchOfferCheck(client: ApiClient, id: string): Promise<OfferCheck> {
  return readJson(
    await client.api.v1.offers[':id'].check.$get({ param: { id } }),
    offerCheckResponseSchema,
  );
}

const invalidate = (queryClient: ReturnType<typeof useQueryClient>) =>
  queryClient.invalidateQueries({ queryKey: OFFERS_KEY });

export function useCreateOffer() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<Offer> =>
      readJson(await client.api.v1.offers.$post({ json: {} }), offerSchema),
    onSuccess: () => invalidate(queryClient),
  });
}

export function useSaveOffer(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: { revision: number; content: OfferDraftContent }): Promise<Offer> =>
      readJson(await client.api.v1.offers[':id'].$put({ param: { id }, json: body }), offerSchema),
    onSuccess: async (offer) => {
      queryClient.setQueryData(offerOptions(client, id).queryKey, offer);
      await queryClient.invalidateQueries({
        queryKey: OFFERS_KEY,
        // The check belongs to a draft; after finalizing it would only answer 409.
        predicate: (entry) => entry.queryKey[1] !== 'detail' && entry.queryKey[1] !== 'check',
      });
    },
  });
}

export function useDiscardOffer(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await readEmpty(await client.api.v1.offers[':id'].$delete({ param: { id } }));
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: [...OFFERS_KEY, 'detail', id] });
      await invalidate(queryClient);
    },
  });
}

/** What a refused finalize says: the findings of the check, kept next to the error. */
export class OfferFinalizeRefused extends Error {
  readonly findings: readonly OfferCheckFinding[];
  constructor(findings: readonly OfferCheckFinding[]) {
    super('OFFER_INCOMPLETE');
    this.name = 'OfferFinalizeRefused';
    this.findings = findings;
  }
}

const refusalSchema = z.object({ findings: z.array(offerCheckFindingSchema) });

export function useFinalizeOffer(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (revision: number): Promise<Offer> => {
      const response = await client.api.v1.offers[':id'].finalize.$post({
        param: { id },
        json: { revision },
      });
      try {
        return await readJson(response, offerSchema);
      } catch (error) {
        if (error instanceof ApiError && error.status === 422) {
          const parsed = refusalSchema.safeParse(error.details);
          throw new OfferFinalizeRefused(parsed.success ? parsed.data.findings : []);
        }
        throw error;
      }
    },
    onSuccess: async (offer) => {
      queryClient.setQueryData(offerOptions(client, id).queryKey, offer);
      await queryClient.invalidateQueries({
        queryKey: OFFERS_KEY,
        // The check belongs to a draft; after finalizing it would only answer 409.
        predicate: (entry) => entry.queryKey[1] !== 'detail' && entry.queryKey[1] !== 'check',
      });
    },
  });
}

export function useDecideOffer(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (decision: 'accept' | 'reject'): Promise<Offer> =>
      readJson(
        decision === 'accept'
          ? await client.api.v1.offers[':id'].accept.$post({ param: { id } })
          : await client.api.v1.offers[':id'].reject.$post({ param: { id } }),
        offerSchema,
      ),
    onSuccess: async (offer) => {
      queryClient.setQueryData(offerOptions(client, id).queryKey, offer);
      await invalidate(queryClient);
    },
  });
}

export function useReviseOffer(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<Offer> =>
      readJson(await client.api.v1.offers[':id'].revise.$post({ param: { id } }), offerSchema),
    onSuccess: () => invalidate(queryClient),
  });
}

export function useConvertOffer(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<ConvertOfferResponse> =>
      readJson(
        await client.api.v1.offers[':id'].convert.$post({ param: { id } }),
        convertOfferResponseSchema,
      ),
    onSuccess: async (result) => {
      queryClient.setQueryData(offerOptions(client, id).queryKey, result.offer);
      await invalidate(queryClient);
      await queryClient.invalidateQueries({ queryKey: ['invoices'] });
    },
  });
}

/** The address of the PDF (relative: the cookie of the same origin travels with it). */
export function offerPdfPath(client: ApiClient, id: string, download: boolean): string {
  const url = client.api.v1.offers[':id'].pdf.$url({
    param: { id },
    query: download ? { download: '1' } : {},
  });
  return `${url.pathname}${url.search}`;
}
