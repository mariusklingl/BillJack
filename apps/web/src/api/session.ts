import type { SessionResponse } from '@billjack/contracts';
import { queryOptions } from '@tanstack/react-query';
import type { Api } from './calls.ts';
import { isApiError } from './error.ts';

/** The one cache entry that says who is signed in. `null` = nobody. */
export const SESSION_KEY = ['session'] as const;

export type CurrentSession = SessionResponse | null;

/**
 * `GET session` is the single source of "am I signed in, and as whom, in which workspace".
 * A 401 is an answer here, not a failure: it becomes `null`. Anything else is an error.
 */
export function sessionQuery(api: Api) {
  return queryOptions({
    queryKey: SESSION_KEY,
    queryFn: async (): Promise<CurrentSession> => {
      try {
        return await api.session.get();
      } catch (error) {
        if (isApiError(error) && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}
