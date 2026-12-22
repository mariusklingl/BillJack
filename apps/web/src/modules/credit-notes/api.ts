// The calls of the corrections module: one function per route of `/api/v1/corrections`, answers
// checked against the contract. A correction changes its invoice as well, so every change
// invalidates both the corrections and the invoices.
import {
  contactListResponseSchema,
  correctionCheckResponseSchema,
  correctionIncompleteDetailsSchema,
  correctionListResponseSchema,
  correctionSourceSchema,
  correctionTotalExceededDetailsSchema,
  invoiceEditorContextSchema,
  invoiceSchema,
  type CorrectionCheck,
  type CorrectionCheckFinding,
  type CorrectionDraftContent,
  type CorrectionListTab,
  type Invoice,
} from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { ApiError, readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const CORRECTIONS_KEY = ['corrections'] as const;
/** The invoices module caches under this key; a correction changes its invoice. */
const INVOICES_KEY = ['invoices'] as const;

export type CorrectionFilters = {
  readonly tab: CorrectionListTab;
  readonly q: string;
  readonly invoiceId?: string;
};

export function correctionListOptions(client: ApiClient, filters: CorrectionFilters, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...CORRECTIONS_KEY, 'list', filters, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.corrections.$get({
          query: {
            limit: String(limit),
            tab: filters.tab,
            ...(filters.q ? { q: filters.q } : {}),
            ...(filters.invoiceId ? { invoiceId: filters.invoiceId } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        correctionListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function correctionOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...CORRECTIONS_KEY, 'detail', id] as const,
    queryFn: async (): Promise<Invoice> =>
      readJson(await client.api.v1.corrections[':id'].$get({ param: { id } }), invoiceSchema),
  });
}

/** The invoice with what was corrected of it; read fresh, it changes with every correction. */
export function correctionSourceOptions(client: ApiClient, invoiceId: string) {
  return queryOptions({
    queryKey: [...CORRECTIONS_KEY, 'source', invoiceId] as const,
    staleTime: 0,
    queryFn: async () =>
      readJson(
        await client.api.v1.corrections.source.$get({ query: { invoiceId } }),
        correctionSourceSchema,
      ),
  });
}

/** The layout of the sheet (the invoices route; the contract is the border between modules). */
export function layoutOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...CORRECTIONS_KEY, 'layout'] as const,
    queryFn: async () =>
      (
        await readJson(
          await client.api.v1.invoices['editor-context'].$get(),
          invoiceEditorContextSchema,
        )
      ).layout,
  });
}

export async function checkCorrection(client: ApiClient, id: string): Promise<CorrectionCheck> {
  return readJson(
    await client.api.v1.corrections[':id'].check.$get({ param: { id } }),
    correctionCheckResponseSchema,
  );
}

export async function saveCorrection(
  client: ApiClient,
  id: string,
  revision: number,
  content: CorrectionDraftContent,
): Promise<Invoice> {
  return readJson(
    await client.api.v1.corrections[':id'].$put({ param: { id }, json: { revision, content } }),
    invoiceSchema,
  );
}

/** Why the server refused to finalize or cancel, as the screen explains it. */
export type Refusal =
  | { readonly kind: 'findings'; readonly findings: readonly CorrectionCheckFinding[] }
  | { readonly kind: 'total'; readonly correctableCents: number; readonly creditedCents: number }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'corrected' }
  | { readonly kind: 'pdf' }
  | { readonly kind: 'stale' }
  | { readonly kind: 'other' };

export function refusalOf(error: unknown): Refusal {
  if (!(error instanceof ApiError)) return { kind: 'other' };
  switch (error.code) {
    case 'CORRECTION_INCOMPLETE': {
      const details = correctionIncompleteDetailsSchema.safeParse(error.details);
      return details.success
        ? { kind: 'findings', findings: details.data.findings }
        : { kind: 'other' };
    }
    case 'CORRECTION_TOTAL_EXCEEDED': {
      const details = correctionTotalExceededDetailsSchema.safeParse(error.details);
      return details.success ? { kind: 'total', ...details.data } : { kind: 'other' };
    }
    case 'INVOICE_ALREADY_CANCELLED':
      return { kind: 'cancelled' };
    case 'INVOICE_ALREADY_CORRECTED':
      return { kind: 'corrected' };
    case 'INVOICE_PDF_FAILED':
      return { kind: 'pdf' };
    case 'INVOICE_DRAFT_STALE':
      return { kind: 'stale' };
    default:
      return { kind: 'other' };
  }
}

const newKey = (): string => crypto.randomUUID();

export function useInvalidateAll() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: CORRECTIONS_KEY });
    await queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
  };
}

/** Contacts for the field "Stornorechnung an" of an invoice taken over without a contact. */
export function contactSearchOptions(client: ApiClient, text: string, enabled: boolean) {
  return queryOptions({
    queryKey: [...CORRECTIONS_KEY, 'contact-search', text] as const,
    enabled,
    queryFn: async () =>
      readJson(
        await client.api.v1.contacts.$get({
          query: { limit: '20', archived: 'exclude', sort: 'name', ...(text ? { q: text } : {}) },
        }),
        contactListResponseSchema,
      ),
  });
}

/** `POST /corrections/cancel` (COR-01): one call creates and finalizes the cancellation. */
export function useCancelInvoice() {
  const client = useApiClient();
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (body: {
      invoiceId: string;
      reason: string;
      contactId?: string;
    }): Promise<Invoice> =>
      readJson(
        await client.api.v1.corrections.cancel.$post(
          { json: body },
          { headers: { 'Idempotency-Key': newKey() } },
        ),
        invoiceSchema,
      ),
    onSuccess: invalidate,
  });
}

/** `POST /corrections`: a partial correction draft of an invoice. */
export function useStartCorrection() {
  const client = useApiClient();
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (invoiceId: string): Promise<Invoice> =>
      readJson(await client.api.v1.corrections.$post({ json: { invoiceId } }), invoiceSchema),
    onSuccess: invalidate,
  });
}

export function useFinalizeCorrection(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (revision: number): Promise<Invoice> =>
      readJson(
        await client.api.v1.corrections[':id'].finalize.$post(
          { param: { id }, json: { revision } },
          { headers: { 'Idempotency-Key': newKey() } },
        ),
        invoiceSchema,
      ),
    onSuccess: invalidate,
  });
}

export function useDiscardCorrection(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const invalidate = useInvalidateAll();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await readEmpty(await client.api.v1.corrections[':id'].$delete({ param: { id } }));
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: [...CORRECTIONS_KEY, 'detail', id] });
      await invalidate();
    },
  });
}

/** The address of the PDF (relative: the cookie of the same origin travels with it). */
export function pdfPath(client: ApiClient, id: string, download: boolean): string {
  const url = client.api.v1.corrections[':id'].pdf.$url({
    param: { id },
    query: download ? { download: '1' } : {},
  });
  return `${url.pathname}${url.search}`;
}
