// The calls of the assets module: one function per route, answers checked against the contract.
// Every change invalidates the module's queries and the reports (depreciation changes the EÜR).
import {
  assetListResponseSchema,
  assetPrefillSchema,
  assetRegisterSchema,
  assetSchema,
  assetLowValueLimitDetailsSchema,
  assetSaleInvoiceInvalidDetailsSchema,
  assetYearLockedDetailsSchema,
  bookDepreciationResultSchema,
  invoiceListResponseSchema,
  type Asset,
  type BookDepreciationResult,
  type CreateAssetRequest,
  type DisposeAssetRequest,
  type UpdateAssetRequest,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { isApiError, readEmpty, readJson, useApiClient, type ApiClient } from '../../api/index.ts';
import { formatMoney } from '../../ui/index.ts';
import { assetText } from './assets.messages.ts';

export const ASSETS_KEY = ['assets'] as const;
const REPORTS_KEY = ['reports'] as const;

export function registerOptions(client: ApiClient, year: number) {
  return queryOptions({
    queryKey: [...ASSETS_KEY, 'register', year] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.assets.register.$get({ query: { year: String(year) } }),
        assetRegisterSchema,
      ),
  });
}

export function assetOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...ASSETS_KEY, 'detail', id] as const,
    queryFn: async (): Promise<Asset> =>
      readJson(await client.api.v1.assets[':id'].$get({ param: { id } }), assetSchema),
  });
}

/** The assets made from the items of a receipt (for its detail page). */
export function receiptAssetsOptions(client: ApiClient, receiptId: string) {
  return queryOptions({
    queryKey: [...ASSETS_KEY, 'of-receipt', receiptId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.assets.$get({ query: { status: 'all', receiptId } }),
        assetListResponseSchema,
      ),
  });
}

export function prefillOptions(client: ApiClient, receiptId: string, receiptItemId: string) {
  return queryOptions({
    queryKey: [...ASSETS_KEY, 'prefill', receiptId, receiptItemId] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.assets.prefill.$get({ query: { receiptId, receiptItemId } }),
        assetPrefillSchema,
      ),
  });
}

/**
 * Invoices an asset may have been sold with (R-AFA-03, R-EUR-03): the newest finalized ones from
 * `from` on (the disposal day may not lie before the acquisition), at most 100.
 */
export function saleInvoiceOptions(client: ApiClient, from: string) {
  return queryOptions({
    queryKey: [...ASSETS_KEY, 'sale-invoices', from] as const,
    queryFn: async () => {
      const page = await readJson(
        await client.api.v1.invoices.$get({
          query: { limit: '100', tab: 'all', sort: '-date', kind: 'invoice', from },
        }),
        invoiceListResponseSchema,
      );
      return page.items.filter((item) => item.status !== 'draft' && item.status !== 'cancelled');
    },
  });
}

/** Address of the register as PDF (relative: the cookie of the same origin travels with it). */
export function registerPdfPath(client: ApiClient, year: number): string {
  const url = client.api.v1.assets.register.pdf.$url({ query: { year: String(year) } });
  return `${url.pathname}${url.search}`;
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: ASSETS_KEY });
    await queryClient.invalidateQueries({ queryKey: REPORTS_KEY });
  };
}

export function useCreateAsset() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (body: CreateAssetRequest): Promise<Asset> =>
      readJson(await client.api.v1.assets.$post({ json: body }), assetSchema),
    onSuccess: invalidate,
  });
}

export function useUpdateAsset(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (body: UpdateAssetRequest): Promise<Asset> =>
      readJson(await client.api.v1.assets[':id'].$put({ param: { id }, json: body }), assetSchema),
    onSuccess: invalidate,
  });
}

export function useDisposeAsset(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (body: DisposeAssetRequest): Promise<Asset> =>
      readJson(
        await client.api.v1.assets[':id'].dispose.$post({ param: { id }, json: body }),
        assetSchema,
      ),
    onSuccess: invalidate,
  });
}

export function useRemoveAsset(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (): Promise<void> => {
      await readEmpty(await client.api.v1.assets[':id'].$delete({ param: { id } }));
    },
    onSuccess: invalidate,
  });
}

export function useBookDepreciation() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (year: number): Promise<BookDepreciationResult> =>
      readJson(
        await client.api.v1.assets.depreciation.book.$post({ json: { year } }),
        bookDepreciationResultSchema,
      ),
    onSuccess: invalidate,
  });
}

/** A German text for a refused call. */
export function errorText(error: unknown): string {
  if (!isApiError(error)) return assetText('error_other');
  switch (error.code) {
    case 'ASSET_YEAR_LOCKED': {
      const details = assetYearLockedDetailsSchema.safeParse(error.details);
      return details.success
        ? assetText('error_ASSET_YEAR_LOCKED', { year: details.data.taxYear })
        : assetText('error_other');
    }
    case 'ASSET_ITEM_NOT_ELIGIBLE':
      return assetText('error_ASSET_ITEM_NOT_ELIGIBLE');
    case 'ASSET_ITEM_TAKEN':
      return assetText('error_ASSET_ITEM_TAKEN');
    case 'ASSET_DISPOSED':
      return assetText('error_ASSET_DISPOSED');
    case 'ASSET_HAS_BOOKINGS':
      return assetText('error_ASSET_HAS_BOOKINGS');
    case 'ASSET_LOW_VALUE_LIMIT': {
      const details = assetLowValueLimitDetailsSchema.safeParse(error.details);
      if (!details.success) return assetText('error_other');
      return details.data.reason === 'confirmation_required'
        ? assetText('error_ASSET_LOW_VALUE_CONFIRM')
        : assetText('error_ASSET_LOW_VALUE_LIMIT', {
            amount: formatMoney(details.data.netCents),
          });
    }
    case 'ASSET_SALE_INVOICE_INVALID': {
      const details = assetSaleInvoiceInvalidDetailsSchema.safeParse(error.details);
      return details.success && details.data.reason === 'taken'
        ? assetText('error_ASSET_SALE_INVOICE_TAKEN')
        : assetText('error_ASSET_SALE_INVOICE_INVALID');
    }
    case 'FORBIDDEN':
      return assetText('error_FORBIDDEN');
    default:
      return assetText('error_other');
  }
}
