// The typed client of the API (hono/client). Only the *type* of the API app is imported: the
// server code never reaches the browser bundle.
// eslint-disable-next-line no-restricted-imports -- type-only import of the API's app type; packages/config/eslint/boundaries.js allows it for the web app (policy) but its package-import list does not yet (see handoff).
import type { AppType } from '@billjack/api/app';
import { hc } from 'hono/client';
import { createTransport, type FetchLike, type TransportHooks } from './transport.ts';

export type ApiClient = ReturnType<typeof hc<AppType>>;

export type ClientOptions = {
  /** Origin of the API. Browser: `window.location.origin` (same origin, cookies only). */
  baseUrl: string;
  /** The network. Tests pass a fake; the app uses the global `fetch`. */
  fetch?: FetchLike;
  hooks?: TransportHooks;
};

export function createClient({ baseUrl, fetch: baseFetch, hooks }: ClientOptions): ApiClient {
  const network: FetchLike = baseFetch ?? ((input, init) => fetch(input, init));
  return hc<AppType>(baseUrl, { fetch: createTransport(network, hooks) });
}
