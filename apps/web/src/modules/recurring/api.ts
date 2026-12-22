// The calls of the recurring module: one function per route, answers checked against the contract.
// Every change invalidates the module's queries and the invoices (a run creates one).
import {
  recurringListResponseSchema,
  recurringRunListResponseSchema,
  recurringRunSchema,
  recurringSummarySchema,
  recurringTemplateSchema,
  type RecurringListTab,
  type RecurringRun,
  type RecurringTemplate,
} from '@billjack/contracts';
import type { recurringTemplateInputSchema } from '@billjack/contracts';
import {
  infiniteQueryOptions,
  queryOptions,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { z } from 'zod';
import { readJson, useApiClient, type ApiClient } from '../../api/index.ts';

/** What the editor sends: every field set (defaults are not left to the server). */
export type TemplateBody = z.infer<typeof recurringTemplateInputSchema>;

export const RECURRING_KEY = ['recurring'] as const;
const INVOICES_KEY = ['invoices'] as const;

export type ListFilters = {
  readonly tab: RecurringListTab;
  readonly q: string;
  readonly contactId: string;
};

const narrowing = (filters: Pick<ListFilters, 'q' | 'contactId'>) => ({
  ...(filters.q ? { q: filters.q } : {}),
  ...(filters.contactId ? { contactId: filters.contactId } : {}),
});

export function templateListOptions(client: ApiClient, filters: ListFilters, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...RECURRING_KEY, 'list', filters, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.recurring.$get({
          query: {
            limit: String(limit),
            tab: filters.tab,
            ...narrowing(filters),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        recurringListResponseSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Counts at the tabs and the monthly value; the tab itself does not narrow them. */
export function templateSummaryOptions(client: ApiClient, filters: ListFilters) {
  const { tab: _tab, ...rest } = filters;
  return queryOptions({
    queryKey: [...RECURRING_KEY, 'summary', rest] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.recurring.summary.$get({ query: narrowing(rest) }),
        recurringSummarySchema,
      ),
  });
}

export function templateOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...RECURRING_KEY, 'detail', id] as const,
    queryFn: async (): Promise<RecurringTemplate> =>
      readJson(
        await client.api.v1.recurring[':id'].$get({ param: { id } }),
        recurringTemplateSchema,
      ),
  });
}

export function runsOptions(client: ApiClient, id: string) {
  return queryOptions({
    queryKey: [...RECURRING_KEY, 'runs', id] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.recurring[':id'].runs.$get({ param: { id } }),
        recurringRunListResponseSchema,
      ),
  });
}

function useInvalidate() {
  const queryClient = useQueryClient();
  return async () => {
    await queryClient.invalidateQueries({ queryKey: RECURRING_KEY });
    await queryClient.invalidateQueries({ queryKey: INVOICES_KEY });
  };
}

export function useCreateTemplate() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: TemplateBody): Promise<RecurringTemplate> =>
      readJson(await client.api.v1.recurring.$post({ json: input }), recurringTemplateSchema),
    onSuccess: invalidate,
  });
}

export function useUpdateTemplate(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (input: TemplateBody & { revision: number }): Promise<RecurringTemplate> =>
      readJson(
        await client.api.v1.recurring[':id'].$put({ param: { id }, json: input }),
        recurringTemplateSchema,
      ),
    onSuccess: invalidate,
  });
}

export type TemplateAction = 'pause' | 'resume' | 'end';

export function useTemplateAction(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (action: TemplateAction): Promise<RecurringTemplate> => {
      const route = client.api.v1.recurring[':id'];
      const response =
        action === 'pause'
          ? await route.pause.$post({ param: { id } })
          : action === 'resume'
            ? await route.resume.$post({ param: { id } })
            : await route.end.$post({ param: { id } });
      return readJson(response, recurringTemplateSchema);
    },
    onSuccess: invalidate,
  });
}

export function useGenerateNow(id: string) {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (): Promise<RecurringRun> =>
      readJson(
        await client.api.v1.recurring[':id'].generate.$post({ param: { id } }),
        recurringRunSchema,
      ),
    onSuccess: invalidate,
  });
}

export type RunAction = 'generate' | 'skip' | 'acknowledge';

export function useRunAction() {
  const client = useApiClient();
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({
      runId,
      action,
    }: {
      runId: string;
      action: RunAction;
    }): Promise<RecurringRun> => {
      const route = client.api.v1.recurring.runs[':runId'];
      const param = { runId };
      const response =
        action === 'generate'
          ? await route.generate.$post({ param })
          : action === 'skip'
            ? await route.skip.$post({ param })
            : await route.acknowledge.$post({ param });
      return readJson(response, recurringRunSchema);
    },
    onSuccess: invalidate,
  });
}
