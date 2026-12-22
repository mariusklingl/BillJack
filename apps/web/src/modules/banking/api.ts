// The calls of the banking module: one function per route, answers checked against the contract.
// A change invalidates what it touches. Uploads are multipart; the file is only ever sent, never
// read by the interface.
import {
  bankImportListResponseSchema,
  coverageConfirmationSchema,
  coverageResponseSchema,
  bankImportMappingResponseSchema,
  bankImportMappingSchema,
  bankImportSchema,
  importPreviewResponseSchema,
  paymentAccountListResponseSchema,
  paymentAccountSchema,
  transactionDetailSchema,
  transactionListResponseSchema,
  transactionSchema,
  transactionSummaryResponseSchema,
  type BankCsvMapping,
  type BankImport,
  type BankImportMapping,
  type CoverageConfirmation,
  type CoverageResponse,
  type CreateCoverageConfirmationRequest,
  type CreateManualTransactionRequest,
  type CreatePaymentAccountRequest,
  type IgnoreTransactionRequest,
  type ImportPreview,
  type PaymentAccount,
  type Transaction,
  type TransactionDetail,
  type UpdatePaymentAccountRequest,
} from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { z } from 'zod';
import { isApiError, readJson, useApiClient, type ApiClient } from '../../api/index.ts';
import type { ListSearch } from './search-params.ts';

export const BANK_KEY = ['bank'] as const;

// ───────────────────────────── accounts ─────────────────────────────

export function accountsOptions(client: ApiClient, archived: 'exclude' | 'include' = 'exclude') {
  return queryOptions({
    queryKey: [...BANK_KEY, 'accounts', archived] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.bank.accounts.$get({ query: { archived } }),
        paymentAccountListResponseSchema,
      ),
  });
}

export function useSaveAccount(accountId: string | null) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (
      body: CreatePaymentAccountRequest | UpdatePaymentAccountRequest,
    ): Promise<PaymentAccount> =>
      accountId === null
        ? readJson(
            await client.api.v1.bank.accounts.$post({ json: body as CreatePaymentAccountRequest }),
            paymentAccountSchema,
          )
        : readJson(
            await client.api.v1.bank.accounts[':id'].$patch({
              param: { id: accountId },
              json: body,
            }),
            paymentAccountSchema,
          ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

export function useArchiveAccount(accountId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (archive: boolean): Promise<PaymentAccount> => {
      const route = client.api.v1.bank.accounts[':id'];
      const response = archive
        ? await route.archive.$post({ param: { id: accountId } })
        : await route.unarchive.$post({ param: { id: accountId } });
      return readJson(response, paymentAccountSchema);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

// ───────────────────────────── statement coverage (R-BANK-07) ─────────────────────────────

export function coverageOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...BANK_KEY, 'coverage'] as const,
    queryFn: async (): Promise<CoverageResponse> =>
      readJson(await client.api.v1.bank.coverage.$get({ query: {} }), coverageResponseSchema),
  });
}

/** "No movements from … to …" – a gap is no gap any more. */
export function useConfirmCoverage() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateCoverageConfirmationRequest): Promise<CoverageConfirmation> =>
      readJson(
        await client.api.v1.bank.coverage.confirmations.$post({ json: body }),
        coverageConfirmationSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

/** Takes a confirmation back; the gap comes back with it. */
export function useWithdrawCoverage() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (confirmationId: string): Promise<CoverageConfirmation> =>
      readJson(
        await client.api.v1.bank.coverage.confirmations[':id'].withdraw.$post({
          param: { id: confirmationId },
        }),
        coverageConfirmationSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

// ───────────────────────────── transactions ─────────────────────────────

/** The filters the list and its summary share. */
const filterQuery = (search: ListSearch) => ({
  tab: search.tab,
  ...(search.account ? { accountId: search.account } : {}),
  ...(search.q ? { q: search.q } : {}),
  ...(search.from ? { from: search.from } : {}),
  ...(search.to ? { to: search.to } : {}),
});

export function transactionListOptions(client: ApiClient, search: ListSearch, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...BANK_KEY, 'transactions', search, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.bank.transactions.$get({
          query: {
            ...filterQuery(search),
            sort: search.sort,
            limit: String(limit),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        transactionListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function transactionSummaryOptions(client: ApiClient, search: ListSearch) {
  return queryOptions({
    queryKey: [...BANK_KEY, 'summary', search] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.bank.transactions.summary.$get({ query: filterQuery(search) }),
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

export function useRecordTransaction() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateManualTransactionRequest): Promise<Transaction> =>
      readJson(await client.api.v1.bank.transactions.$post({ json: body }), transactionSchema),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

export function useChangeNote(transactionId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (note: string | null): Promise<Transaction> =>
      readJson(
        await client.api.v1.bank.transactions[':id'].$patch({
          param: { id: transactionId },
          json: { note },
        }),
        transactionSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

export function useIgnoreTransaction(transactionId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    /** A reason ignores the movement (R-EUR-05); `null` takes it back. */
    mutationFn: async (ignore: IgnoreTransactionRequest | null): Promise<Transaction> => {
      const route = client.api.v1.bank.transactions[':id'];
      const response = ignore
        ? await route.ignore.$post({ param: { id: transactionId }, json: ignore })
        : await route.unignore.$post({ param: { id: transactionId } });
      return readJson(response, transactionSchema);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

// ───────────────────────────── imports ─────────────────────────────

/** The header of the file is not the one of the profile: nothing was imported (R-BANK-01). */
export class HeaderMismatchError extends Error {
  /** The columns the profile expects, and the ones the file has (shortened by the server). */
  readonly expected: readonly string[];
  readonly found: readonly string[];
  constructor(expected: readonly string[], found: readonly string[]) {
    super('BANK_IMPORT_HEADER_MISMATCH');
    this.name = 'HeaderMismatchError';
    this.expected = expected;
    this.found = found;
  }
}

const mismatchDetailsSchema = z.object({
  expected: z.array(z.string()),
  found: z.array(z.string()),
});

/**
 * Like `readJson`, but a refused header is turned into `HeaderMismatchError`, so the screen can
 * show what was expected and what was found.
 */
async function readUpload<S extends z.ZodType>(response: Response, schema: S) {
  try {
    return await readJson(response, schema);
  } catch (error) {
    if (isApiError(error) && error.code === 'BANK_IMPORT_HEADER_MISMATCH') {
      const parsed = mismatchDetailsSchema.safeParse(error.details);
      if (parsed.success) throw new HeaderMismatchError(parsed.data.expected, parsed.data.found);
    }
    throw error;
  }
}

export function importsOptions(client: ApiClient, accountId: string | null, limit = 20) {
  return infiniteQueryOptions({
    queryKey: [...BANK_KEY, 'imports', accountId, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.bank.imports.$get({
          query: {
            limit: String(limit),
            ...(accountId ? { accountId } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        bankImportListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function usePreviewImport() {
  const client = useApiClient();
  return useMutation({
    mutationFn: async (input: { file: File; accountId: string }): Promise<ImportPreview> =>
      readUpload(
        await client.api.v1.bank.imports.preview.$post({
          form: { file: input.file, accountId: input.accountId },
        }),
        importPreviewResponseSchema,
      ),
  });
}

export function useConfirmImport() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      file: File;
      accountId: string;
      sha256: string;
      /** Lines of `possiblyExisting` the user chose to take over after all. */
      include?: readonly number[];
    }): Promise<BankImport> =>
      readUpload(
        await client.api.v1.bank.imports.$post({
          form: {
            file: input.file,
            accountId: input.accountId,
            sha256: input.sha256,
            ...(input.include && input.include.length > 0
              ? { include: input.include.join(',') }
              : {}),
          },
        }),
        bankImportSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

// ───────────────────────────── column mapping (`custom_csv`) ─────────────────────────────

export function importMappingOptions(client: ApiClient, accountId: string) {
  return queryOptions({
    queryKey: [...BANK_KEY, 'import-mapping', accountId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.bank.accounts[':id']['import-mapping'].$get({
          param: { id: accountId },
        }),
        bankImportMappingResponseSchema,
      ),
  });
}

/** Stores a confirmed mapping; the server reads the whole file with it first. */
export function useSaveMapping() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      file: File;
      accountId: string;
      mapping: BankCsvMapping;
    }): Promise<BankImportMapping> =>
      readJson(
        await client.api.v1.bank.accounts[':id']['import-mapping'].$post({
          param: { id: input.accountId },
          form: { file: input.file, mapping: JSON.stringify(input.mapping) },
        }),
        bankImportMappingSchema,
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: BANK_KEY });
    },
  });
}

/** The address that downloads the stored original file of an import. */
export function importFileUrl(importId: string): string {
  return `/api/v1/bank/imports/${importId}/file`;
}
