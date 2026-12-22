// The calls of the dashboard module: one function per route, answers checked against the
// contract. The overview and the worklist are reads; nothing here writes (checking the chain of
// the audit log is a POST, but it only recomputes and compares).
import {
  auditPageSchema,
  auditVerifyResponseSchema,
  dashboardSchema,
  workItemsResponseSchema,
  type DashboardQuery,
} from '@billjack/contracts';
import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { readJson, type ApiClient } from '../../api/index.ts';

export const DASHBOARD_KEY = ['dashboard'] as const;

export function overviewOptions(client: ApiClient, query: DashboardQuery = {}) {
  return queryOptions({
    queryKey: [...DASHBOARD_KEY, 'overview', query.year, query.month] as const,
    queryFn: async () =>
      readJson(
        await client.api.v1.dashboard.$get({
          query: {
            ...(query.year === undefined ? {} : { year: query.year }),
            ...(query.month === undefined ? {} : { month: query.month }),
          },
        }),
        dashboardSchema,
      ),
  });
}

export function workItemsOptions(client: ApiClient) {
  return queryOptions({
    queryKey: [...DASHBOARD_KEY, 'work-items'] as const,
    queryFn: async () =>
      readJson(await client.api.v1.dashboard['work-items'].$get(), workItemsResponseSchema),
  });
}

export type HistoryFilters = {
  readonly entityType?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
};

export function historyOptions(client: ApiClient, filters: HistoryFilters, limit = 50) {
  return infiniteQueryOptions({
    queryKey: [...DASHBOARD_KEY, 'history', filters, limit] as const,
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam }) =>
      readJson(
        await client.api.v1.audit.$get({
          query: {
            limit: String(limit),
            ...(filters.entityType ? { entityType: filters.entityType } : {}),
            ...(filters.from ? { from: filters.from } : {}),
            ...(filters.to ? { to: filters.to } : {}),
            ...(pageParam ? { cursor: pageParam } : {}),
          },
        }),
        auditPageSchema,
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** `POST /audit/verify` – recomputes the hash chain of the audit log (owners only). */
export async function verifyAuditChain(client: ApiClient) {
  return readJson(await client.api.v1.audit.verify.$post(), auditVerifyResponseSchema);
}
