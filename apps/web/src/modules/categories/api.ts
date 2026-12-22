// The calls of the categories module: one function per route, answers checked against the
// contract. Pages use the hooks below; a change invalidates what it touches.
import {
  categoryListResponseSchema,
  categorySchema,
  euerPositionsResponseSchema,
  type Category,
  type CategoryDirection,
  type CreateCategoryRequest,
  type UpdateCategoryRequest,
} from '@billjack/contracts';
import { queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

export const CATEGORIES_KEY = ['categories'] as const;

export type CategoryListParams = {
  readonly archived: 'exclude' | 'include';
  readonly direction?: CategoryDirection | undefined;
};

export function categoryListOptions(client: ApiClient, params: CategoryListParams) {
  return queryOptions({
    queryKey: [...CATEGORIES_KEY, 'list', params.archived, params.direction ?? 'all'] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.categories.$get({
          query: {
            archived: params.archived,
            ...(params.direction ? { direction: params.direction } : {}),
          },
        }),
        categoryListResponseSchema,
      ),
  });
}

export function euerPositionsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...CATEGORIES_KEY, 'euer-positions'] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.categories['euer-positions'].$get({ query: {} }),
        euerPositionsResponseSchema,
      ),
  });
}

/** Creates (without `categoryId`) or updates a category. */
export function useSaveCategory(categoryId: string | null) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateCategoryRequest & UpdateCategoryRequest): Promise<Category> =>
      categoryId === null
        ? readJson(await client.api.v1.categories.$post({ json: body }), categorySchema)
        : readJson(
            await client.api.v1.categories[':id'].$patch({ param: { id: categoryId }, json: body }),
            categorySchema,
          ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY }),
  });
}

export function useArchiveCategory() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; archive: boolean }): Promise<Category> => {
      const route = client.api.v1.categories[':id'];
      const response = input.archive
        ? await route.archive.$post({ param: { id: input.id } })
        : await route.unarchive.$post({ param: { id: input.id } });
      return readJson(response, categorySchema);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: CATEGORIES_KEY }),
  });
}

/** A personal mark of the signed-in member. */
export function useSetFavorite() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (input: { id: string; favorite: boolean }): Promise<Category> =>
      readJson(
        await client.api.v1.categories[':id'].favorite.$put({
          param: { id: input.id },
          json: { favorite: input.favorite },
        }),
        categorySchema,
      ),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [...CATEGORIES_KEY, 'list'] }),
  });
}
