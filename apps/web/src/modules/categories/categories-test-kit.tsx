// Helpers for the tests of the categories module: a small stateful fake server (session,
// categories, positions, favourites), a router and the API providers. Not imported by app code.
import {
  createCategoryRequestSchema,
  setCategoryFavoriteRequestSchema,
  updateCategoryRequestSchema,
  type Category,
  type EuerPlacement,
  type SessionResponse,
  type WorkspaceRole,
} from '@billjack/contracts';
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

export function apiFailure(status: number, code: string): Response {
  return json({ error: { code, message: 'x', requestId: 'req-1' } }, status);
}

const placement = (lineNo: number, kennzahl: string, label: string): EuerPlacement => ({
  taxYear: 2026,
  lineNo,
  kennzahl,
  label,
  verified: false,
});

let counter = 0;
export function category(overrides: Partial<Category> = {}): Category {
  counter += 1;
  return {
    id: `0190a000-0000-7000-8000-0000000002${String(counter).padStart(2, '0')}`,
    key: null,
    name: 'Kategorie',
    description: null,
    group: 'other',
    direction: 'expense',
    euerPosition: 'euer.ba.uebrige',
    euerPositionMemo: null,
    placement: placement(60, '183', 'Übrige unbeschränkt abziehbare Betriebsausgaben'),
    allowsDirect: true,
    isRecurringDefault: false,
    defaultPrivateSharePct: 0,
    requiredDetails: [],
    isSystem: false,
    isFavorite: false,
    archivedAt: null,
    ...overrides,
  };
}

/** Invented categories, in the order the API would list them. */
export function sampleCategories(): Category[] {
  return [
    category({
      id: '0190a000-0000-7000-8000-000000000101',
      key: 'invoice_revenue',
      name: 'Umsätze aus Rechnungen',
      description: 'Einnahmen aus deinen Ausgangsrechnungen.',
      group: 'income',
      direction: 'income',
      euerPosition: 'euer.be.ku',
      placement: placement(12, '111', 'Betriebseinnahmen als Kleinunternehmer'),
      isSystem: true,
    }),
    category({
      id: '0190a000-0000-7000-8000-000000000102',
      key: 'software_subscriptions',
      name: 'Software, Abos & Lizenzen',
      description: 'Laufende Software-Abos, Lizenzen und Cloud-Dienste.',
      group: 'it',
      euerPosition: 'euer.ba.edv_laufend',
      placement: placement(50, '228', 'Laufende EDV-Kosten'),
      isSystem: true,
    }),
    category({
      id: '0190a000-0000-7000-8000-000000000103',
      key: 'hosting_domains',
      name: 'Hosting & Domains',
      description: 'Webhosting, Server, Domains und Cloud-Speicher.',
      group: 'it',
      euerPosition: 'euer.ba.edv_laufend',
      placement: placement(50, '228', 'Laufende EDV-Kosten'),
      isSystem: true,
    }),
    category({
      id: '0190a000-0000-7000-8000-000000000104',
      key: 'office_supplies',
      name: 'Bürobedarf, Porto, Fachliteratur',
      description: 'Bürobedarf, Porto und Kleinteile bis 250 € netto.',
      group: 'office',
      euerPosition: 'euer.ba.arbeitsmittel',
      placement: placement(51, '229', 'Arbeitsmittel (Bürobedarf, Porto, Fachliteratur)'),
      isSystem: true,
    }),
    category({
      id: '0190a000-0000-7000-8000-000000000105',
      key: 'internal_transfer',
      name: 'Umbuchung zwischen eigenen Konten',
      description: 'Hat keine Auswirkung auf die EÜR.',
      group: 'neutral',
      direction: 'neutral',
      euerPosition: null,
      placement: null,
      isSystem: true,
    }),
  ];
}

export const positions = {
  taxYear: 2026,
  verified: false,
  items: [
    {
      key: 'euer.ba.edv_laufend',
      section: 'expense' as const,
      kind: 'value' as const,
      placement: placement(50, '228', 'Laufende EDV-Kosten'),
    },
    {
      key: 'euer.ba.arbeitsmittel',
      section: 'expense' as const,
      kind: 'value' as const,
      placement: placement(51, '229', 'Arbeitsmittel (Bürobedarf, Porto, Fachliteratur)'),
    },
    {
      key: 'euer.ba.uebrige',
      section: 'expense' as const,
      kind: 'value' as const,
      placement: placement(60, '183', 'Übrige unbeschränkt abziehbare Betriebsausgaben'),
    },
    {
      key: 'euer.be.ku',
      section: 'income' as const,
      kind: 'value' as const,
      placement: placement(12, '111', 'Betriebseinnahmen als Kleinunternehmer'),
    },
  ],
};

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
  categories?: Category[];
  /** Replaces the answer of a route, keyed `"METHOD /path"` (after `/api/v1/categories`). */
  overrides?: Record<string, () => Response>;
};

/** Renders `ui` in the providers; the fake server keeps the categories and applies changes. */
export function renderWithCategories(ui: ReactNode, options: FakeOptions = {}) {
  const { role = 'owner', overrides = {} } = options;
  const state = { categories: options.categories ?? sampleCategories() };
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const body = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body });
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace('/api/v1/', '');
    if (path === 'session') return Promise.resolve(json(sessionFor(role)));
    const route = path.replace(/^categories/, '');
    const override = overrides[`${method} ${route}`];
    if (override) return Promise.resolve(override());
    if (method === 'GET' && route === '') {
      const archived = searchParams.get('archived') ?? 'exclude';
      const direction = searchParams.get('direction');
      const items = state.categories.filter(
        (item) =>
          (archived === 'include' || (archived === 'only') === (item.archivedAt !== null)) &&
          (direction === null || item.direction === direction),
      );
      return Promise.resolve(json({ taxYear: 2026, items }));
    }
    if (method === 'GET' && route === '/euer-positions') return Promise.resolve(json(positions));
    if (method === 'POST' && route === '') {
      const request = createCategoryRequestSchema.parse(body);
      const created = category({
        ...request,
        placement: positions.items.find((p) => p.key === request.euerPosition)?.placement ?? null,
        isSystem: false,
      });
      state.categories.push(created);
      return Promise.resolve(json(created, 201));
    }
    const match = /^\/([^/]+)(?:\/(archive|unarchive|favorite))?$/.exec(route);
    const target = state.categories.find((item) => item.id === match?.[1]);
    if (!match || !target) return Promise.resolve(apiFailure(404, 'NOT_FOUND'));
    const action = match[2];
    if (method === 'PATCH') Object.assign(target, updateCategoryRequestSchema.parse(body));
    if (action === 'archive') target.archivedAt = '2027-03-05T09:30:00.000Z';
    if (action === 'unarchive') target.archivedAt = null;
    if (action === 'favorite')
      target.isFavorite = setCategoryFavoriteRequestSchema.parse(body).favorite;
    return Promise.resolve(json(target));
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: '/', component: () => ui });
  const others = ['/settings/company', '/settings/tax-status', '/settings/categories'].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: () => null }),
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
  return { calls, state };
}
