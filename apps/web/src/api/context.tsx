import { createContext, useContext, type ReactNode } from 'react';
import type { Permission } from '@billjack/contracts';
import { roleAllows } from '@billjack/contracts';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { Api } from './calls.ts';
import type { ApiClient } from './client.ts';
import { sessionQuery } from './session.ts';

const ApiContext = createContext<Api | null>(null);

/** The query cache is the only store of server data. No retries on its own: the UI offers them. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 30_000, refetchOnWindowFocus: true },
      mutations: { retry: false },
    },
  });
}

export function ApiProvider({
  api,
  queryClient,
  children,
}: {
  api: Api;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <ApiContext value={api}>
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    </ApiContext>
  );
}

export function useApi(): Api {
  const api = useContext(ApiContext);
  if (!api) throw new Error('useApi must be used inside <ApiProvider>');
  return api;
}

/**
 * The typed client (hono/client) for the calls of a module. Use it only in the module's
 * `api.ts`, and read every answer with `readJson`/`readEmpty` against the contract.
 */
export function useApiClient(): ApiClient {
  return useApi().client;
}

/**
 * Whether the signed-in member may do this in the active workspace. Only for showing and
 * hiding: the API decides (docs/security.md).
 */
export function useCan(permission: Permission): boolean {
  const session = useQuery(sessionQuery(useApi())).data;
  const role = session?.activeWorkspace?.role;
  return role ? roleAllows(role, permission) : false;
}
