import { errorResponseSchema } from '@billjack/contracts';
import { networkError } from './error.ts';

export type TransportHooks = {
  /**
   * The server answered 401 `UNAUTHENTICATED`: there is no valid session (any more). Called for
   * every such answer; the caller decides whether this is news (an expired session) or expected
   * (the first `GET session` of a visitor).
   */
  onUnauthenticated?: (request: { method: string; path: string }) => void;
  /**
   * The server answered 401 `REAUTHENTICATION_REQUIRED`. Resolve `true` once the user has
   * confirmed password and code (`POST session/reauth`): the call is then repeated – once.
   */
  requestReauthentication?: () => Promise<boolean>;
};

/** What the typed client hands to its `fetch` option (`hono/client` calls it with a URL string). */
export type FetchLike = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

async function codeOf(response: Response): Promise<string | undefined> {
  try {
    const parsed = errorResponseSchema.safeParse(await response.clone().json());
    return parsed.success ? parsed.data.error.code : undefined;
  } catch {
    return undefined;
  }
}

function describe(input: RequestInfo | URL, init: RequestInit | undefined) {
  const url = new URL(
    typeof input === 'string' || input instanceof URL ? input : input.url,
    'http://localhost',
  );
  return { method: (init?.method ?? 'GET').toUpperCase(), path: url.pathname };
}

/**
 * The one place that talks to the network. It adds nothing to a request except sending cookies
 * of the same origin (no tokens, no custom headers), turns a dead connection into an `ApiError`
 * and handles the two 401 cases:
 * - `REAUTHENTICATION_REQUIRED`: asks for a fresh check and repeats the call exactly once;
 * - `UNAUTHENTICATED`: tells the app that the session is gone.
 */
export function createTransport(baseFetch: FetchLike, hooks: TransportHooks = {}): FetchLike {
  async function send(input: RequestInfo | URL, init: RequestInit | undefined): Promise<Response> {
    try {
      return await baseFetch(input, { ...init, credentials: 'same-origin' });
    } catch {
      throw networkError();
    }
  }

  return async (input, init) => {
    const response = await send(input, init);
    if (response.status !== 401) return response;
    const code = await codeOf(response);
    if (code === 'REAUTHENTICATION_REQUIRED' && hooks.requestReauthentication) {
      const confirmed = await hooks.requestReauthentication();
      if (!confirmed) return response;
      // Exactly one repetition: a second 401 is returned as it is, never looped.
      return send(input, init);
    }
    if (code === 'UNAUTHENTICATED') hooks.onUnauthenticated?.(describe(input, init));
    return response;
  };
}
