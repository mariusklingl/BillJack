// The calls of the catalog module: one function per route, answers checked against the
// contract. Pages use the hooks below; a change invalidates what it touches.
import {
  productListResponseSchema,
  productSchema,
  type CreateProductRequest,
  type Product,
  type ProductListQuery,
  type UpdateProductRequest,
} from '@billjack/contracts';
import { infiniteQueryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { useApiClient, readJson, type ApiClient } from '../../api/index.ts';

export const PRODUCTS_KEY = ['products'] as const;

export type ListParams = Pick<ProductListQuery, 'q' | 'kind' | 'archived' | 'sort'>;

const queryOf = (params: ListParams, cursor: string | undefined, limit: number) => ({
  limit: String(limit),
  archived: params.archived ?? 'exclude',
  sort: params.sort ?? 'name',
  ...(params.q ? { q: params.q } : {}),
  ...(params.kind ? { kind: params.kind } : {}),
  ...(cursor ? { cursor } : {}),
});

export function productListOptions(client: ApiClient, params: ListParams, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...PRODUCTS_KEY, 'list', params, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.products.$get({ query: queryOf(params, pageParam, limit) }),
        productListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useSaveProduct(productId: string | null) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateProductRequest | UpdateProductRequest): Promise<Product> =>
      productId === null
        ? readJson(await client.api.v1.products.$post({ json: body }), productSchema)
        : readJson(
            await client.api.v1.products[':id'].$patch({
              param: { id: productId },
              json: { ...body, number: body.number ?? null },
            }),
            productSchema,
          ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PRODUCTS_KEY });
    },
  });
}

export function useArchiveProduct(productId: string) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (archive: boolean): Promise<Product> => {
      const route = client.api.v1.products[':id'];
      const response = archive
        ? await route.archive.$post({ param: { id: productId } })
        : await route.unarchive.$post({ param: { id: productId } });
      return readJson(response, productSchema);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: PRODUCTS_KEY });
    },
  });
}
