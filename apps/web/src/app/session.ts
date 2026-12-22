import { useQuery } from '@tanstack/react-query';
import type { SessionResponse, WorkspaceRole } from '@billjack/contracts';
import { sessionQuery, useApi } from '../api/index.ts';

/** The current session from the cache (the route guard has loaded it). */
export function useSession(): SessionResponse | null {
  const api = useApi();
  const query = useQuery(sessionQuery(api));
  return query.data ?? null;
}

export function useRole(): WorkspaceRole | null {
  return useSession()?.activeWorkspace?.role ?? null;
}
