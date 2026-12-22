// The calls of the search: one function per route, answers checked against the contract.
import {
  activityListResponseSchema,
  invoiceListResponseSchema,
  receiptListResponseSchema,
  searchResponseSchema,
  type ActivityEntityType,
} from '@billjack/contracts';
import { queryOptions } from '@tanstack/react-query';
import { readJson, type ApiClient } from '../../api/index.ts';

/** Shorter input is not sent (the server wants at least two characters). */
export const SEARCH_MIN_CHARS = 2;

export function searchOptions(client: ApiClient, query: string) {
  return queryOptions({
    queryKey: ['search', query] as const,
    queryFn: async () =>
      readJson(await client.api.v1.search.$get({ query: { q: query } }), searchResponseSchema),
    enabled: query.trim().length >= SEARCH_MIN_CHARS,
    staleTime: 15_000,
  });
}

export function activityOptions(
  client: ApiClient,
  entityType: ActivityEntityType,
  entityId: string,
  limit: number,
) {
  return queryOptions({
    // Everything that changes a document or a contact ends up here: kept fresh on mount.
    queryKey: ['activities', entityType, entityId, limit] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.activities.$get({
          query: { entityType, entityId, limit: String(limit) },
        }),
        activityListResponseSchema,
      ),
  });
}

/**
 * The documents of a contact come from the lists of the owning modules (filter `contactId`). The
 * invoice list holds one kind at a time, so invoices and corrections are asked for separately.
 */
export function contactInvoicesOptions(client: ApiClient, contactId: string) {
  const page = async (kind: 'invoice' | 'correction') =>
    readJson(
      await client.api.v1.invoices.$get({
        query: { contactId, kind, limit: '20', tab: 'all', sort: '-date' },
      }),
      invoiceListResponseSchema,
    );
  return queryOptions({
    queryKey: ['invoices', 'of-contact', contactId] as const,
    queryFn: async () => {
      const [invoices, corrections] = await Promise.all([page('invoice'), page('correction')]);
      return { items: [...invoices.items, ...corrections.items] };
    },
  });
}

export function contactReceiptsOptions(client: ApiClient, contactId: string) {
  return queryOptions({
    queryKey: ['receipts', 'of-contact', contactId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.receipts.$get({
          query: { contactId, limit: '20', tab: 'all', sort: '-date' },
        }),
        receiptListResponseSchema,
      ),
  });
}
