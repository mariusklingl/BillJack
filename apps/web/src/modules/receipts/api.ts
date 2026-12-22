// The calls of the receipts module: one function per route, answers checked against the contract.
// Pages use the hooks below; a change invalidates what it touches. Uploads are multipart; the
// file is only ever sent, and shown from the bytes this client loaded (never from a link to the
// API). Contacts and categories are found over their HTTP routes (the contract is the border
// between modules).
import {
  cancelReceiptResponseSchema,
  categoryListResponseSchema,
  contactListResponseSchema,
  contactSchema,
  receiptCheckFindingSchema,
  receiptCheckResponseSchema,
  receiptListResponseSchema,
  receiptSchema,
  receiptSummaryResponseSchema,
  receiptUploadResponseSchema,
  type CancelReceiptRequest,
  type FinalizeReceiptRequest,
  type Receipt,
  type ReceiptCheck,
  type ReceiptCheckFinding,
  type ReceiptDirection,
  type ReceiptDraftContent,
  type ReceiptUploadResponse,
} from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';
import type { ListSearch } from './search-params.ts';

export const RECEIPTS_KEY = ['receipts'] as const;

type Filters = Pick<ListSearch, 'tab' | 'direction' | 'q' | 'from' | 'to' | 'categoryId' | 'sort'>;

const filterQuery = (filters: Pick<Filters, 'direction' | 'q' | 'from' | 'to' | 'categoryId'>) => ({
  direction: filters.direction,
  ...(filters.q ? { q: filters.q } : {}),
  ...(filters.from ? { from: filters.from } : {}),
  ...(filters.to ? { to: filters.to } : {}),
  ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
});

export function receiptListOptions(client: ApiClient, filters: Filters, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...RECEIPTS_KEY, 'list', filters, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.receipts.$get({
          query: {
            limit: String(limit),
            tab: filters.tab,
            sort: filters.sort,
            ...filterQuery(filters),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        receiptListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Counts at the tabs and the open sums; the tab itself does not narrow them. */
export function receiptSummaryOptions(client: ApiClient, filters: Filters) {
  const { tab: _tab, sort: _sort, ...narrowing } = filters;
  return queryOptions({
    queryKey: [...RECEIPTS_KEY, 'summary', narrowing] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.receipts.summary.$get({ query: filterQuery(narrowing) }),
        receiptSummaryResponseSchema,
      ),
  });
}

export function receiptOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...RECEIPTS_KEY, 'detail', id] as const,
    queryFn: async (): Promise<Receipt> =>
      readJson(await client.api.v1.receipts[':id'].$get({ param: { id } }), receiptSchema),
  });
}

/** `GET /:id/check`: reads the draft as the server stores it (for the duplicates); never cached. */
export function receiptCheckOptions(client: ApiClient, id: string, revision: number) {
  return queryOptions({
    queryKey: [...RECEIPTS_KEY, 'check', id, revision] as const,
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<ReceiptCheck> =>
      readJson(
        await client.api.v1.receipts[':id'].check.$get({ param: { id } }),
        receiptCheckResponseSchema,
      ),
  });
}

/** Every category, archived ones included: the editor shows what a draft already points to. */
export function categoriesOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...RECEIPTS_KEY, 'categories'] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.categories.$get({ query: { archived: 'include' } }),
        categoryListResponseSchema,
      ),
  });
}

export function contactSearchOptions(client: ApiClient, text: string) {
  return queryOptions({
    queryKey: [...RECEIPTS_KEY, 'contact-search', text] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.contacts.$get({
          query: { limit: '20', archived: 'exclude', sort: 'name', ...(text ? { q: text } : {}) },
        }),
        contactListResponseSchema,
      ),
  });
}

export function contactNameOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...RECEIPTS_KEY, 'contact-name', id] as const,
    queryFn: async () =>
      (await readJson(await client.api.v1.contacts[':id'].$get({ param: { id } }), contactSchema))
        .displayName,
  });
}

/** One save of the draft: the whole content with the revision the person last read. */
export async function saveDraft(
  client: ApiClient,
  id: string,
  revision: number,
  content: ReceiptDraftContent,
): Promise<Receipt> {
  return readJson(
    await client.api.v1.receipts[':id'].$put({ param: { id }, json: { revision, content } }),
    receiptSchema,
  );
}

export type NewDraft = { source: 'manual' | 'self_made'; direction: ReceiptDirection };

export function useCreateDraft() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: NewDraft): Promise<Receipt> =>
      readJson(await client.api.v1.receipts.$post({ json: input }), receiptSchema),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
    },
  });
}

/** `POST /upload`: one file, one call. The answer carries the receipts with the same file. */
export async function uploadReceiptFile(
  client: ApiClient,
  file: File,
  direction: ReceiptDirection,
): Promise<ReceiptUploadResponse> {
  return readJson(
    await client.api.v1.receipts.upload.$post({ form: { file, direction } }),
    receiptUploadResponseSchema,
  );
}

export function useDiscardDraft(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await readEmpty(await client.api.v1.receipts[':id'].$delete({ param: { id } }));
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: [...RECEIPTS_KEY, 'detail', id] });
      await queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
    },
  });
}

/** `PUT /:id/file`: replaces the file of a draft. Does not change the revision. */
export async function replaceReceiptFile(
  client: ApiClient,
  id: string,
  file: File,
): Promise<ReceiptUploadResponse> {
  return readJson(
    await client.api.v1.receipts[':id'].file.$put({ param: { id }, form: { file } }),
    receiptUploadResponseSchema,
  );
}

/** `DELETE /:id/file`: takes the file off a draft. */
export async function removeReceiptFile(client: ApiClient, id: string): Promise<Receipt> {
  return readJson(
    await client.api.v1.receipts[':id'].file.$delete({ param: { id } }),
    receiptSchema,
  );
}

/** The stored bytes of the file, loaded over the typed client (inline delivery). */
export async function fetchReceiptFile(client: ApiClient, id: string): Promise<Blob> {
  const response = await client.api.v1.receipts[':id'].file.$get({ param: { id }, query: {} });
  await readEmpty(response);
  return response.blob();
}

/** What a refused finalize says: the findings of the check, kept next to the error. */
export class FinalizeRefused extends Error {
  readonly error: ApiError;
  readonly findings: readonly ReceiptCheckFinding[];
  constructor(error: ApiError, findings: readonly ReceiptCheckFinding[]) {
    super(error.code);
    this.name = 'FinalizeRefused';
    this.error = error;
    this.findings = findings;
  }
}

const refusalDetailsSchema = z.object({ findings: z.array(receiptCheckFindingSchema) });

/**
 * `POST /:id/finalize` with an `Idempotency-Key` (a repeated request returns the receipt). A 422
 * `RECEIPT_INCOMPLETE` carries the blockers in `details.findings`.
 */
export async function finalizeReceipt(
  client: ApiClient,
  id: string,
  body: FinalizeReceiptRequest,
  idempotencyKey: string,
): Promise<Receipt> {
  const response = await client.api.v1.receipts[':id'].finalize.$post(
    { param: { id }, json: body },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  try {
    return await readJson(response, receiptSchema);
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      const parsed = refusalDetailsSchema.safeParse(error.details);
      throw new FinalizeRefused(error, parsed.success ? parsed.data.findings : []);
    }
    throw error;
  }
}

export function useCancelReceipt(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CancelReceiptRequest) =>
      readJson(
        await client.api.v1.receipts[':id'].cancel.$post({ param: { id }, json: body }),
        cancelReceiptResponseSchema,
      ),
    onSuccess: async (result) => {
      queryClient.setQueryData(receiptOptions(client, id).queryKey, result.receipt);
      await queryClient.invalidateQueries({
        queryKey: RECEIPTS_KEY,
        predicate: (entry) => entry.queryKey[1] !== 'detail',
      });
    },
  });
}

/** The address of the file (relative: the cookie of the same origin travels with it). */
export function filePath(client: ApiClient, id: string, download: boolean): string {
  const url = client.api.v1.receipts[':id'].file.$url({
    param: { id },
    query: download ? { download: '1' } : {},
  });
  return `${url.pathname}${url.search}`;
}

export function exportPath(client: ApiClient, filters: Filters): string {
  const url = client.api.v1.receipts.export.$url({
    query: { tab: filters.tab, ...filterQuery(filters) },
  });
  return `${url.pathname}${url.search}`;
}
