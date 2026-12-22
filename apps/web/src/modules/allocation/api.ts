// The calls of the allocation module: one function per route, answers checked against the
// contract. A write invalidates what it touches (bank lines, documents, suggestions). Reading
// never writes: suggestions are computed by `POST /suggestions/refresh`, which the workbench
// calls on its own when it opens.
import {
  allocationListResponseSchema,
  allocationResultSchema,
  allocationRuleSchema,
  candidateListResponseSchema,
  invoiceSchema,
  paymentAccountListResponseSchema,
  receiptSchema,
  categoryListResponseSchema,
  companyProfileSchema,
  confirmSuggestionsResponseSchema,
  periodLockListResponseSchema,
  refreshSuggestionsResponseSchema,
  ruleDraftResponseSchema,
  ruleListResponseSchema,
  suggestionListResponseSchema,
  suggestionSchema,
  transactionDetailSchema,
  transactionListResponseSchema,
  transactionSchema,
  transactionSummaryResponseSchema,
  unallocatedTransactionsResponseSchema,
  unpaidReceiptsResponseSchema,
  type AllocateRequest,
  type AllocationListQuery,
  type AllocationResult,
  type AllocationRule,
  type CloseRestRequest,
  type DirectBookingRequest,
  type IgnoreTransactionRequest,
  type RuleInput,
  type Transaction,
  type TransactionDetail,
} from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';
import type { QueueSearch } from './search-params.ts';

export const ALLOCATION_KEY = ['allocation'] as const;
/** The bank lines and what is shown of them elsewhere (balance, open counters). */
const BANK_KEY = ['bank'] as const;
const INVOICES_KEY = ['invoices'] as const;
const RECEIPTS_KEY = ['receipts'] as const;

// ───────────────────────────── the queue: bank lines ─────────────────────────────

const queueFilter = (search: QueueSearch, tab: QueueSearch['tab']) => ({
  tab,
  ...(search.account ? { accountId: search.account } : {}),
  ...(search.q ? { q: search.q } : {}),
});

export function queueOptions(client: ApiClient, search: QueueSearch, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...BANK_KEY, 'queue', search.tab, search.account, search.q, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.bank.transactions.$get({
          query: {
            ...queueFilter(search, search.tab),
            sort: '-date',
            limit: String(limit),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        transactionListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** The counters of the tabs: one summary per tab, the same account and search. */
export function queueSummaryOptions(
  client: ApiClient,
  search: QueueSearch,
  tab: QueueSearch['tab'],
) {
  return queryOptions({
    queryKey: [...BANK_KEY, 'queue-summary', tab, search.account, search.q] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.bank.transactions.summary.$get({ query: queueFilter(search, tab) }),
        transactionSummaryResponseSchema,
      ),
  });
}

export function transactionOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...BANK_KEY, 'transaction', id] as const,
    queryFn: async (): Promise<TransactionDetail> =>
      readJson(
        await client.api.v1.bank.transactions[':id'].$get({ param: { id } }),
        transactionDetailSchema,
      ),
  });
}

export function useIgnoreTransaction() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    /** A reason ignores the line (R-EUR-05); `null` takes it back. */
    mutationFn: async (input: {
      id: string;
      ignore: IgnoreTransactionRequest | null;
    }): Promise<Transaction> => {
      const route = client.api.v1.bank.transactions[':id'];
      const response = input.ignore
        ? await route.ignore.$post({ param: { id: input.id }, json: input.ignore })
        : await route.unignore.$post({ param: { id: input.id } });
      return readJson(response, transactionSchema);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
      await queryClient.invalidateQueries({ queryKey: ALLOCATION_KEY });
    },
  });
}

// ───────────────────────────── suggestions and candidates ─────────────────────────────

export function suggestionsOptions(client: ApiClient, transactionId: string) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'suggestions', transactionId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.allocation.transactions[':id'].suggestions.$get({
          param: { id: transactionId },
        }),
        suggestionListResponseSchema,
      ),
    staleTime: 30_000,
  });
}

export function candidatesOptions(client: ApiClient, transactionId: string, q: string) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'candidates', transactionId, q] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.allocation.candidates.$get({
          query: { transactionId, ...(q ? { q } : {}), limit: '50' },
        }),
        candidateListResponseSchema,
      ),
  });
}

export function useRefreshSuggestions() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (transactionIds?: readonly string[]) =>
      readJson(
        await client.api.v1.allocation.suggestions.refresh.$post({
          json: transactionIds ? { transactionIds: [...transactionIds] } : {},
        }),
        refreshSuggestionsResponseSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [...ALLOCATION_KEY, 'suggestions'] });
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

export function useRejectSuggestion() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      readJson(
        await client.api.v1.allocation.suggestions[':id'].reject.$post({ param: { id } }),
        suggestionSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [...ALLOCATION_KEY, 'suggestions'] });
    },
  });
}

export function useConfirmSuggestions() {
  const client = useApiClient();
  const invalidate = useInvalidateAfterWrite();
  return useMutation({
    mutationFn: async (suggestionIds: readonly string[]) =>
      readJson(
        await client.api.v1.allocation.suggestions.confirm.$post({
          json: { suggestionIds: [...suggestionIds] },
        }),
        confirmSuggestionsResponseSchema,
      ),
    onSuccess: invalidate,
  });
}

// ───────────────────────────── allocations ─────────────────────────────

/** After anything that moves money between a line and a document: refresh everything it shows. */
function useInvalidateAfterWrite() {
  const queryClient = useQueryClient();
  return async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ALLOCATION_KEY }),
      queryClient.invalidateQueries({ queryKey: BANK_KEY }),
      queryClient.invalidateQueries({ queryKey: INVOICES_KEY }),
      queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY }),
    ]);
  };
}

export function allocationsOfOptions(client: ApiClient, owner: AllocationListQuery) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'of', owner] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.allocation.allocations.$get({
          query: {
            ...(owner.transactionId ? { transactionId: owner.transactionId } : {}),
            ...(owner.invoiceId ? { invoiceId: owner.invoiceId } : {}),
            ...(owner.receiptId ? { receiptId: owner.receiptId } : {}),
          },
        }),
        allocationListResponseSchema,
      ),
  });
}

export function useAllocate() {
  const client = useApiClient();
  const invalidate = useInvalidateAfterWrite();
  return useMutation({
    mutationFn: async (body: AllocateRequest): Promise<AllocationResult> =>
      readJson(
        await client.api.v1.allocation.allocations.$post({ json: body }),
        allocationResultSchema,
      ),
    onSuccess: invalidate,
  });
}

export function useBookDirect() {
  const client = useApiClient();
  const invalidate = useInvalidateAfterWrite();
  return useMutation({
    mutationFn: async (body: DirectBookingRequest): Promise<AllocationResult> =>
      readJson(
        await client.api.v1.allocation.allocations.direct.$post({ json: body }),
        allocationResultSchema,
      ),
    onSuccess: invalidate,
  });
}

export function useCloseRest() {
  const client = useApiClient();
  const invalidate = useInvalidateAfterWrite();
  return useMutation({
    mutationFn: async (body: CloseRestRequest): Promise<AllocationResult> =>
      readJson(
        await client.api.v1.allocation.allocations.close.$post({ json: body }),
        allocationResultSchema,
      ),
    onSuccess: invalidate,
  });
}

export function useReverseAllocation() {
  const client = useApiClient();
  const invalidate = useInvalidateAfterWrite();
  return useMutation({
    mutationFn: async (input: { id: string; reason: string | null }): Promise<AllocationResult> =>
      readJson(
        await client.api.v1.allocation.allocations[':id'].reverse.$post({
          param: { id: input.id },
          json: { reason: input.reason },
        }),
        allocationResultSchema,
      ),
    onSuccess: invalidate,
  });
}

export function ruleDraftOptions(client: ApiClient, allocationId: string) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'rule-draft', allocationId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.allocation.allocations[':id']['rule-draft'].$get({
          param: { id: allocationId },
        }),
        ruleDraftResponseSchema,
      ),
  });
}

// ───────────────────────────── rules ─────────────────────────────

export function rulesOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'rules'] as const,
    queryFn: async () =>
      readJson(await client.api.v1.allocation.rules.$get(), ruleListResponseSchema),
  });
}

export function useSaveRule(ruleId: string | null) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: RuleInput): Promise<AllocationRule> =>
      ruleId === null
        ? readJson(await client.api.v1.allocation.rules.$post({ json: body }), allocationRuleSchema)
        : readJson(
            await client.api.v1.allocation.rules[':id'].$put({ param: { id: ruleId }, json: body }),
            allocationRuleSchema,
          ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [...ALLOCATION_KEY, 'rules'] });
    },
  });
}

export function useArchiveRule() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string): Promise<void> => {
      await readEmpty(await client.api.v1.allocation.rules[':id'].$delete({ param: { id } }));
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: [...ALLOCATION_KEY, 'rules'] });
    },
  });
}

// ───────────────────────────── work lists and locks ─────────────────────────────

export type Period = { readonly from: string | null; readonly to: string | null };

const periodQuery = (period: Period) => ({
  ...(period.from ? { from: period.from } : {}),
  ...(period.to ? { to: period.to } : {}),
});

export function unallocatedOptions(client: ApiClient, period: Period) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'worklist-transactions', period] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.allocation.worklists.transactions.$get({ query: periodQuery(period) }),
        unallocatedTransactionsResponseSchema,
      ),
  });
}

export function unpaidReceiptsOptions(client: ApiClient, period: Period) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'worklist-receipts', period] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.allocation.worklists.receipts.$get({ query: periodQuery(period) }),
        unpaidReceiptsResponseSchema,
      ),
  });
}

export function periodLocksOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'period-locks'] as const,
    queryFn: async () =>
      readJson(await client.api.v1.allocation['period-locks'].$get(), periodLockListResponseSchema),
  });
}

// ───────────────────────────── what other modules own ─────────────────────────────

/** The categories for direct booking and rule actions (all, not archived). */
export function categoriesOptions(client: ApiClient) {
  return queryOptions({
    queryKey: ['categories', 'list', 'exclude', 'all'] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.categories.$get({ query: { archived: 'exclude' } }),
        categoryListResponseSchema,
      ),
  });
}

/** The company settings carry the write-off limit (`writeoffLimitCents`, R-ZUO-04). */
export function companyOptions(client: ApiClient) {
  return queryOptions({
    queryKey: ['settings', 'company'] as const,
    queryFn: async () =>
      readJson(await client.api.v1.settings.company.$get(), companyProfileSchema),
  });
}

/** The payment accounts for the account filter of the queue. */
export function accountsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...BANK_KEY, 'accounts', 'exclude'] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.bank.accounts.$get({ query: { archived: 'exclude' } }),
        paymentAccountListResponseSchema,
      ),
  });
}

/** The number of an invoice or a receipt, for a line "Rechnung RE-1" (the allocation has only the id). */
export function documentLabelOptions(
  client: ApiClient,
  type: 'invoice' | 'receipt' | 'category',
  id: string,
) {
  return queryOptions({
    queryKey: [...ALLOCATION_KEY, 'label', type, id] as const,
    staleTime: 5 * 60_000,
    queryFn: async (): Promise<string | null> => {
      if (type === 'invoice') {
        const invoice = await readJson(
          await client.api.v1.invoices[':id'].$get({ param: { id } }),
          invoiceSchema,
        );
        return invoice.number;
      }
      if (type === 'receipt') {
        const receipt = await readJson(
          await client.api.v1.receipts[':id'].$get({ param: { id } }),
          receiptSchema,
        );
        return receipt.number ?? receipt.counterpartyName ?? null;
      }
      return null;
    },
  });
}
