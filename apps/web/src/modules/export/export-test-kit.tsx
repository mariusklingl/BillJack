// Helpers for the tests of the export module: a small stateful fake server (session, jobs, start,
// address, download), a router and the API providers. The answers follow the contract; error
// bodies are the ones of the API's integration test. Not imported by app code.
import type { ExportJob, SessionResponse, WorkspaceRole } from '@billjack/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { Toaster, TooltipProvider } from '../../ui/index.ts';

const WORKSPACE_ID = '0190a000-0000-7000-8000-000000000011';

export type RecordedCall = { url: string; method: string; body: unknown };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const apiError = (status: number, code: string, details?: Record<string, unknown>) =>
  json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );

let counter = 0;
export function job(overrides: Partial<ExportJob> = {}): ExportJob {
  counter += 1;
  return {
    id: `0190a000-0000-7000-8000-0000000007${String(counter).padStart(2, '0')}`,
    kind: 'tax_year',
    year: 2026,
    status: 'done',
    failure: null,
    createdAt: '2027-03-05T09:00:00.000Z',
    startedAt: '2027-03-05T09:00:01.000Z',
    finishedAt: '2027-03-05T09:00:05.000Z',
    expiresAt: '2999-01-01T00:00:00.000Z',
    sizeBytes: 2_500_000,
    sha256: 'a'.repeat(64),
    tableCount: 30,
    rowCount: 400,
    fileCount: 12,
    downloadedAt: null,
    ...overrides,
  };
}

const user = {
  id: '0190a000-0000-7000-8000-000000000001',
  name: 'Jana Petersen',
  email: 'jana@billjack.example',
  initials: 'JP',
  locale: 'de',
  isInstanceAdmin: false,
  twoFactorEnabled: true,
};

const sessionFor = (role: WorkspaceRole): SessionResponse => ({
  user,
  activeWorkspace: { id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role },
  workspaces: [{ id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role }],
});

export type FakeOptions = {
  role?: WorkspaceRole;
  jobs?: ExportJob[];
  /** Replaces the answer of a route, keyed `"METHOD /path"` (after `/api/v1/export`). */
  overrides?: Record<string, () => Response>;
};

/** Renders `ui` at `/` in the providers; the fake server keeps the jobs. */
export function renderWithExport(ui: ReactNode, options: FakeOptions = {}) {
  const { role = 'owner', overrides = {} } = options;
  const state = { jobs: options.jobs ?? [] };
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const body = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body });
    const { pathname } = new URL(url);
    const path = pathname.replace('/api/v1/', '');
    if (path === 'session') return Promise.resolve(json(sessionFor(role)));
    const route = path.replace(/^export/, '');
    const override = overrides[`${method} ${route}`];
    if (override) return Promise.resolve(override());
    if (method === 'GET' && route === '/jobs') return Promise.resolve(json({ items: state.jobs }));
    if (method === 'POST' && (route === '/full' || route === '/tax-year')) {
      const created = job({
        kind: route === '/full' ? 'full' : 'tax_year',
        year: route === '/full' ? null : (body as { year: number }).year,
        status: 'queued',
        sizeBytes: null,
        sha256: null,
        expiresAt: null,
        finishedAt: null,
      });
      state.jobs = [created, ...state.jobs];
      return Promise.resolve(json(created, 201));
    }
    if (method === 'POST' && /^\/jobs\/[^/]+\/ticket$/.test(route)) {
      return Promise.resolve(
        json({
          url: `/api/v1/export/download/${'t'.repeat(43)}`,
          expiresAt: '2027-03-05T09:02:00.000Z',
        }),
      );
    }
    if (method === 'POST' && route.startsWith('/download/')) {
      return Promise.resolve(
        new Response(new Uint8Array([80, 75, 5, 6]), {
          status: 200,
          headers: { 'Content-Type': 'application/zip' },
        }),
      );
    }
    return Promise.resolve(apiError(500, 'INTERNAL'));
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: '/', component: () => ui });
  const others = ['/settings/export', '/settings/company', '/settings/tax-status'].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: () => <h1>Seite {path}</h1> }),
  );
  const router = createRouter({
    routeTree: root.addChildren([page, ...others]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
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
  return { calls, state, router };
}
