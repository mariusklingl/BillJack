// The calls of the invoices module: one function per route, answers checked against the contract.
// Pages use the hooks below; a change invalidates what it touches. Contacts and products are
// found over their HTTP routes (the contract is the border between modules).
import {
  contactListResponseSchema,
  contactSchema,
  eInvoiceSchema,
  eInvoiceStateSchema,
  invoiceCheckResponseSchema,
  invoiceContactDefaultsSchema,
  invoiceEditorContextSchema,
  invoiceListResponseSchema,
  invoiceSchema,
  invoiceSummaryResponseSchema,
  productListResponseSchema,
  type FinalizeInvoiceRequest,
  type Invoice,
  type InvoiceCheck,
  type InvoiceCheckFinding,
  type InvoiceContactDefaults,
  type InvoiceDraftContent,
} from '@billjack/contracts';
import { invoiceCheckFindingSchema } from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';
import type { ListSearch } from './search-params.ts';

export const INVOICES_KEY = ['invoices'] as const;

type Filters = Pick<ListSearch, 'tab' | 'q' | 'from' | 'to' | 'contactId' | 'sort'>;

const filterQuery = (filters: Pick<Filters, 'q' | 'from' | 'to' | 'contactId'>) => ({
  kind: 'invoice' as const,
  ...(filters.q ? { q: filters.q } : {}),
  ...(filters.from ? { from: filters.from } : {}),
  ...(filters.to ? { to: filters.to } : {}),
  ...(filters.contactId ? { contactId: filters.contactId } : {}),
});

export function invoiceListOptions(client: ApiClient, filters: Filters, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...INVOICES_KEY, 'list', filters, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.invoices.$get({
          query: {
            limit: String(limit),
            tab: filters.tab,
            sort: filters.sort,
            ...filterQuery(filters),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        invoiceListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Counts at the tabs and the sums above the list; the tab itself does not narrow them. */
export function invoiceSummaryOptions(client: ApiClient, filters: Filters) {
  const { tab: _tab, sort: _sort, ...narrowing } = filters;
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'summary', narrowing] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.invoices.summary.$get({ query: filterQuery(narrowing) }),
        invoiceSummaryResponseSchema,
      ),
  });
}

export function invoiceOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'detail', id] as const,
    queryFn: async (): Promise<Invoice> =>
      readJson(await client.api.v1.invoices[':id'].$get({ param: { id } }), invoiceSchema),
  });
}

export function editorContextOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'editor-context'] as const,
    // The number preview and the sender change with other work: look again when the editor opens.
    staleTime: 0,
    queryFn: async () =>
      readJson(await client.api.v1.invoices['editor-context'].$get(), invoiceEditorContextSchema),
  });
}

export async function fetchContactDefaults(
  client: ApiClient,
  contactId: string,
): Promise<InvoiceContactDefaults> {
  return readJson(
    await client.api.v1.invoices['contact-defaults'].$get({ query: { contactId } }),
    invoiceContactDefaultsSchema,
  );
}

/** What the editor needs of a contact besides the defaults: its name for the field. */
export function contactNameOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'contact-name', id] as const,
    queryFn: async () =>
      (await readJson(await client.api.v1.contacts[':id'].$get({ param: { id } }), contactSchema))
        .displayName,
  });
}

export function contactSearchOptions(client: ApiClient, text: string) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'contact-search', text] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.contacts.$get({
          query: {
            limit: '20',
            archived: 'exclude',
            sort: 'name',
            ...(text ? { q: text } : {}),
          },
        }),
        contactListResponseSchema,
      ),
  });
}

export function productSearchOptions(client: ApiClient, text: string) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'product-search', text] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.products.$get({
          query: { limit: '20', archived: 'exclude', sort: 'name', ...(text ? { q: text } : {}) },
        }),
        productListResponseSchema,
      ),
  });
}

/** `GET /:id/check`: reads the draft as it is stored; never cached. */
export function invoiceCheckOptions(client: ApiClient, id: string, revision: number) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'check', id, revision] as const,
    staleTime: 0,
    gcTime: 0,
    queryFn: async (): Promise<InvoiceCheck> =>
      readJson(
        await client.api.v1.invoices[':id'].check.$get({ param: { id } }),
        invoiceCheckResponseSchema,
      ),
  });
}

/** One save of the draft: the whole content with the revision the person last read (INV-09). */
export async function saveDraft(
  client: ApiClient,
  id: string,
  revision: number,
  content: InvoiceDraftContent,
): Promise<Invoice> {
  return readJson(
    await client.api.v1.invoices[':id'].$put({ param: { id }, json: { revision, content } }),
    invoiceSchema,
  );
}

export function useCreateDraft() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<Invoice> =>
      readJson(await client.api.v1.invoices.$post({ json: {} }), invoiceSchema),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
    },
  });
}

export function useDiscardDraft(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await readEmpty(await client.api.v1.invoices[':id'].$delete({ param: { id } }));
    },
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: [...INVOICES_KEY, 'detail', id] });
      await queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
    },
  });
}

export function useDuplicateInvoice(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<Invoice> =>
      readJson(
        await client.api.v1.invoices[':id'].duplicate.$post({ param: { id } }),
        invoiceSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
    },
  });
}

/** What a refused finalize says: the findings of the check, kept next to the error. */
export class FinalizeRefused extends Error {
  readonly error: ApiError;
  readonly findings: readonly InvoiceCheckFinding[];
  constructor(error: ApiError, findings: readonly InvoiceCheckFinding[]) {
    super(error.code);
    this.name = 'FinalizeRefused';
    this.error = error;
    this.findings = findings;
  }
}

const refusalDetailsSchema = z.object({ findings: z.array(invoiceCheckFindingSchema) });

/**
 * `POST /:id/finalize` with an `Idempotency-Key` (a repeated request returns the invoice, not a
 * second number). A 422 carries the findings of the check in `details`.
 */
export async function finalizeInvoice(
  client: ApiClient,
  id: string,
  body: FinalizeInvoiceRequest,
  idempotencyKey: string,
): Promise<Invoice> {
  const response = await client.api.v1.invoices[':id'].finalize.$post(
    { param: { id }, json: body },
    { headers: { 'Idempotency-Key': idempotencyKey } },
  );
  try {
    return await readJson(response, invoiceSchema);
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) {
      const parsed = refusalDetailsSchema.safeParse(error.details);
      throw new FinalizeRefused(error, parsed.success ? parsed.data.findings : []);
    }
    throw error;
  }
}

/** The address of a download (relative: the cookie of the same origin travels with it). */
export function pdfPath(client: ApiClient, id: string, download: boolean): string {
  const url = client.api.v1.invoices[':id'].pdf.$url({
    param: { id },
    query: download ? { download: '1' } : {},
  });
  return `${url.pathname}${url.search}`;
}

export function exportPath(client: ApiClient, filters: Filters): string {
  const url = client.api.v1.invoices.export.$url({
    query: { tab: filters.tab, ...filterQuery(filters) },
  });
  return `${url.pathname}${url.search}`;
}

// ── e-invoice (INV-20) ────────────────────────────────────────────────────

export function eInvoiceStateOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...INVOICES_KEY, 'e-invoice', id] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.invoices[':id']['e-invoice'].$get({ param: { id } }),
        eInvoiceStateSchema,
      ),
  });
}

export function eInvoiceXmlPath(client: ApiClient, id: string): string {
  const url = client.api.v1.invoices[':id']['e-invoice'].xml.$url({ param: { id } });
  return `${url.pathname}${url.search}`;
}

export function useCreateEInvoice(id: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      readJson(
        await client.api.v1.invoices[':id']['e-invoice'].$post({ param: { id } }),
        eInvoiceSchema,
      ),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: eInvoiceStateOptions(client, id).queryKey }),
  });
}
