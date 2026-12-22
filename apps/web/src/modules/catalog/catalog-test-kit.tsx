// Helpers for the page tests of the catalog module: a scripted server (session and products),
// a router with the two routes and invented products. Not imported by app code.
import type { Product, WorkspaceRole } from '@billjack/contracts';
import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { TooltipProvider } from '../../ui/index.ts';
import { NewProductPage, ProductsPage } from './ProductsPage.tsx';

export type RecordedCall = { url: string; method: string; body: unknown; headers: Headers };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function apiFailure(status: number, code: string): Response {
  return json({ error: { code, message: 'x', requestId: 'req-1' } }, status);
}

/** A fake network that answers every call with `reply` and records the calls. */
function scriptedFetch(reply: (call: RecordedCall) => Response) {
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const call: RecordedCall = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    return Promise.resolve(reply(call));
  };
  return { fetch: fetchLike, calls };
}

export const ID = {
  pflege: '01939c4e-0000-7000-8000-000000000001',
  hosting: '01939c4e-0000-7000-8000-000000000002',
  created: '01939c4e-0000-7000-8000-0000000000ff',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';

export const pflege: Product = {
  id: ID.pflege,
  number: 'P-003',
  kind: 'service',
  name: 'Website-Pflege',
  description: 'Inhaltspflege und Updates nach Aufwand',
  unit: 'Stunden',
  priceCents: 8500,
  internalNote: 'Ab 01.07. neuer Stundensatz.',
  archivedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

export const hosting: Product = {
  ...pflege,
  id: ID.hosting,
  number: null,
  kind: 'article',
  name: 'Hosting Plan S',
  description: null,
  unit: 'Halbjahr',
  priceCents: 12000,
  internalNote: null,
};

export const products = [pflege, hosting];

export type Backend = {
  readonly role?: WorkspaceRole;
  /** Answers `GET /products`; the default returns the two products. */
  readonly list?: (query: URLSearchParams) => Response;
  /** Answers every other call to a product route (`POST`, `PATCH`, archive …). */
  readonly write?: (call: RecordedCall, path: string) => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  return scriptedFetch((call) => {
    const url = new URL(call.url);
    const path = url.pathname;
    if (path === '/api/v1/session') {
      return json({
        user: {
          id: '01939c4e-0000-7000-8000-0000000000d1',
          name: 'Jana Petersen',
          email: 'jana@billjack.example',
          initials: 'JP',
          locale: 'de-DE',
          isInstanceAdmin: false,
          twoFactorEnabled: true,
        },
        activeWorkspace: {
          id: '01939c4e-0000-7000-8000-0000000000e1',
          name: 'Nordlicht Webstudio',
          role,
        },
        workspaces: [],
      });
    }
    if (path === '/api/v1/settings/units' && call.method === 'GET') {
      return json({
        items: ['Stück', 'Stunden', 'Monat', 'pauschal'].map((label, index) => ({
          id: `01939c4e-0000-7000-8000-00000000f00${String(index)}`,
          label,
        })),
      });
    }
    if (path === '/api/v1/products' && call.method === 'GET') {
      return options.list?.(url.searchParams) ?? json({ items: products });
    }
    return options.write?.(call, path) ?? apiFailure(500, 'INTERNAL');
  });
}

export async function renderProducts(
  initialPath: string,
  network: ReturnType<typeof backend> = backend(),
) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    path: '/products',
    component: ProductsPage,
  });
  const fresh = createRoute({
    getParentRoute: () => root,
    path: '/products/new',
    component: NewProductPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, fresh]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
  });
  render(
    <ApiProvider api={api} queryClient={queryClient}>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider>
          <RouterProvider router={router} />
        </TooltipProvider>
      </QueryClientProvider>
    </ApiProvider>,
  );
  await screen.findAllByRole('heading');
  return { network, router };
}

/** The product list calls, in order. */
export const listCalls = (network: ReturnType<typeof backend>) =>
  network.calls
    .filter((call) => call.method === 'GET' && new URL(call.url).pathname === '/api/v1/products')
    .map((call) => new URL(call.url).searchParams);
