// Helpers for the page tests of the settings module: the page inside a memory router with the
// API providers, a role, and a scripted network that answers by method and path.
import type { SessionResponse, WorkspaceRole } from '@billjack/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { Toaster, TooltipProvider } from '../../ui/index.ts';

export const WORKSPACE_ID = '0190a000-0000-7000-8000-000000000011';

const user = {
  id: '0190a000-0000-7000-8000-000000000001',
  name: 'Jana Petersen',
  email: 'jana@billjack.example',
  initials: 'JP',
  locale: 'de',
  isInstanceAdmin: false,
  twoFactorEnabled: true,
};

export const sessionFor = (role: WorkspaceRole): SessionResponse => ({
  user,
  activeWorkspace: { id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role },
  workspaces: [{ id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role }],
});

export type RecordedCall = { url: string; method: string; body: unknown; headers: Headers };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const noContent = (): Response => new Response(null, { status: 204 });

export function apiFailure(
  status: number,
  code: string,
  details?: Record<string, unknown>,
): Response {
  return json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );
}

export type Handler = (call: RecordedCall) => Response | Promise<Response>;
/** Keys are `"METHOD /path"` (without `/api/v1/settings`, query string cut off). */
export type Routes = Record<string, Handler | Response>;

export function renderSettingsPage(
  Page: () => ReactNode,
  options: { path: string; role?: WorkspaceRole; routes: Routes },
) {
  const { path, role = 'owner', routes } = options;
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const call: RecordedCall = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    const pathname = new URL(url).pathname.replace('/api/v1/', '');
    if (pathname === 'session') return json(sessionFor(role));
    const handler = routes[`${call.method} ${pathname.replace(/^settings/, '')}`];
    if (handler === undefined) return apiFailure(404, 'NOT_FOUND');
    return typeof handler === 'function' ? await handler(call) : handler.clone();
  };
  const network = { calls, fetch: fetchLike };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path, component: Page });
  const others = [
    '/settings/company',
    '/settings/tax-status',
    '/settings/number-sequences',
    '/settings/text-templates',
    '/settings/layout',
    '/settings/units',
    '/settings/members',
    '/settings/changes',
  ]
    .filter((other) => other !== path)
    .map((other) =>
      createRoute({ getParentRoute: () => root, path: other, component: () => null }),
    );
  const router = createRouter({
    routeTree: root.addChildren([page, ...others]),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  render(
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </ApiProvider>,
  );
  return { network, queryClient };
}

/** Waits until the page (not its loading skeleton) is there. */
export const pageHeading = (name: string) => screen.findByRole('heading', { level: 1, name });
