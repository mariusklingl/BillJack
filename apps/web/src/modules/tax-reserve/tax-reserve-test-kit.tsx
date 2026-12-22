// Helpers for the tests of the tax-reserve module: a small stateful fake server (session,
// overview, settings, notices), a router and the API providers. The answers follow the contract;
// the 400 answer is the one of the API's integration test. Not imported by app code.
import {
  createTaxPrepaymentNoticeRequestSchema,
  saveTaxReserveSettingsRequestSchema,
  type SessionResponse,
  type TaxPrepaymentNotice,
  type TaxReserveOverview,
  type TaxReserveSettings,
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

export const failure = (status: number) =>
  json({ error: { code: 'INTERNAL', message: 'x', requestId: 'req-1' } }, status);

/** Invented figures of March 2027: 38.765,45 € profit, 30 %, 3.000 € paid, Q1 paid. */
export function reserve(
  overrides: Partial<Extract<TaxReserveOverview, { enabled: true }>> = {},
): TaxReserveOverview {
  return {
    enabled: true,
    year: 2027,
    today: '2027-03-05',
    rateBp: 3000,
    profitCents: 3_876_545,
    targetCents: 1_162_964,
    paidCents: 300_000,
    openCents: 862_964,
    overpaidCents: 0,
    categoryId: '0190a000-0000-7000-8000-000000000301',
    bankBalance: {
      totalCents: 3_526_545,
      accountCount: 1,
      lastImportAt: '2027-03-04T10:15:00.000Z',
    },
    reverseCharge: { period: '2027-Q1', taxCents: 3_800 },
    prepayments: {
      noticeId: '0190a000-0000-7000-8000-000000000401',
      noticeDate: '2027-02-14',
      totalCents: 1_200_000,
      quarters: [
        {
          quarter: 1,
          nominalDate: '2027-03-10',
          dueDate: '2027-03-10',
          amountCents: 300_000,
          cumulativeCents: 300_000,
          paid: true,
        },
        {
          quarter: 2,
          nominalDate: '2027-06-10',
          dueDate: '2027-06-10',
          amountCents: 300_000,
          cumulativeCents: 600_000,
          paid: false,
        },
        {
          quarter: 3,
          nominalDate: '2027-09-10',
          dueDate: '2027-09-10',
          amountCents: 300_000,
          cumulativeCents: 900_000,
          paid: false,
        },
        {
          quarter: 4,
          nominalDate: '2027-12-10',
          dueDate: '2027-12-10',
          amountCents: 300_000,
          cumulativeCents: 1_200_000,
          paid: false,
        },
      ],
    },
    ...overrides,
  };
}

export const OFF: TaxReserveOverview = { enabled: false, year: 2027 };

let counter = 0;
export function notice(overrides: Partial<TaxPrepaymentNotice> = {}): TaxPrepaymentNotice {
  counter += 1;
  return {
    id: `0190a000-0000-7000-8000-0000000005${String(counter).padStart(2, '0')}`,
    taxYear: 2027,
    q1Cents: 300_000,
    q2Cents: 300_000,
    q3Cents: 300_000,
    q4Cents: 300_000,
    totalCents: 1_200_000,
    noticeDate: '2027-02-14',
    current: true,
    createdAt: '2027-02-20T09:00:00.000Z',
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
  overview?: TaxReserveOverview;
  settings?: TaxReserveSettings;
  notices?: TaxPrepaymentNotice[];
  /** Replaces the answer of a route, keyed `"METHOD /path"` (after `/api/v1/tax-reserve`). */
  overrides?: Record<string, () => Response>;
};

const OFF_SETTINGS: TaxReserveSettings = {
  enabled: false,
  rateBp: null,
  validFrom: null,
  history: [],
};

/** Renders `ui` at `/` in the providers; the fake server keeps settings and notices. */
export function renderWithReserve(ui: ReactNode, options: FakeOptions = {}) {
  const { role = 'owner', overrides = {} } = options;
  const state = {
    overview: options.overview ?? OFF,
    settings: options.settings ?? OFF_SETTINGS,
    notices: options.notices ?? [],
  };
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
    const route = path.replace(/^tax-reserve/, '');
    const override = overrides[`${method} ${route}`];
    if (override) return Promise.resolve(override());
    if (method === 'GET' && route === '') return Promise.resolve(json(state.overview));
    if (method === 'GET' && route === '/settings') return Promise.resolve(json(state.settings));
    if (method === 'PUT' && route === '/settings') {
      const request = saveTaxReserveSettingsRequestSchema.parse(body);
      const row = {
        id: `0190a000-0000-7000-8000-0000000006${String(state.settings.history.length).padStart(2, '0')}`,
        enabled: request.enabled,
        rateBp: request.rateBp,
        validFrom: '2027-03-05',
        createdAt: '2027-03-05T09:30:00.000Z',
      };
      state.settings = {
        enabled: request.enabled,
        rateBp: request.rateBp,
        validFrom: '2027-03-05',
        history: [row, ...state.settings.history],
      };
      return Promise.resolve(json(state.settings));
    }
    if (method === 'GET' && route === '/notices')
      return Promise.resolve(json({ items: state.notices }));
    if (method === 'POST' && route === '/notices') {
      const request = createTaxPrepaymentNoticeRequestSchema.parse(body);
      const created = notice({
        ...request,
        totalCents: request.q1Cents + request.q2Cents + request.q3Cents + request.q4Cents,
        current: true,
      });
      state.notices = [
        created,
        ...state.notices.map((item) =>
          item.taxYear === created.taxYear ? { ...item, current: false } : item,
        ),
      ];
      return Promise.resolve(json(created, 201));
    }
    return Promise.resolve(failure(500));
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: '/', component: () => ui });
  const others = ['/settings/tax', '/settings/company', '/settings/tax-status'].map((path) =>
    createRoute({
      getParentRoute: () => root,
      path,
      component: () => <h1>Seite {path}</h1>,
    }),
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
