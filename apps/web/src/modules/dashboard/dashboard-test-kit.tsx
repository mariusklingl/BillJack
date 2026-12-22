// Helpers for the page tests of the dashboard module: a scripted server with invented figures
// and a router with the routes the pages link to. Not imported by app code.
import type { AuditEntry, Dashboard, WorkItem, WorkspaceRole } from '@billjack/contracts';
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
import { DashboardPage } from './DashboardPage.tsx';
import { HistoryPage } from './HistoryPage.tsx';
import { WorkPage } from './WorkPage.tsx';

export type RecordedCall = { url: string; method: string };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const failure = (status: number) =>
  json({ error: { code: 'INTERNAL', message: 'x', requestId: 'req-1' } }, status);

const ID = {
  account: '01939c4e-0000-7000-8000-0000000000a1',
  transaction: '01939c4e-0000-7000-8000-0000000000b1',
  template: '01939c4e-0000-7000-8000-0000000000c1',
  audit: '01939c4e-0000-7000-8000-0000000000d1',
  entity: '01939c4e-0000-7000-8000-0000000000e1',
} as const;

const months = (values: readonly (number | null)[]) => [...values];

/** Invented figures for March 2027; the months after it have not begun (null). */
export function dashboard(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    today: '2027-03-05',
    year: 2027,
    month: 3,
    yearFigures: { incomeCents: 4_200_00, expenseCents: 1_150_50, profitCents: 3_049_50 },
    monthFigures: { incomeCents: 1_200_00, expenseCents: 300_00, profitCents: 900_00 },
    months: {
      income: months([1_500_00, 1_500_00, 1_200_00, ...Array<null>(9).fill(null)]),
      expense: months([400_00, 450_50, 300_00, ...Array<null>(9).fill(null)]),
      profit: months([1_100_00, 1_049_50, 900_00, ...Array<null>(9).fill(null)]),
    },
    invoices: {
      openCount: 3,
      openCents: 2_380_00,
      overdueCount: 1,
      overdueCents: 595_00,
      draftCount: 2,
    },
    completeness: {
      transactionsWithoutDocument: 4,
      receiptsWithoutPayment: 2,
      receiptsOpenCents: 149_70,
    },
    accounts: {
      items: [{ id: ID.account, name: 'Geschäftskonto', kind: 'bank', balanceCents: 5_320_00 }],
      totalCents: 5_320_00,
    },
    recentTransactions: [
      {
        id: ID.transaction,
        bookingDate: '2027-03-04',
        counterpartyName: 'Holzwerk Nord GmbH',
        amountCents: 595_00,
      },
    ],
    upcomingRecurring: [
      {
        templateId: ID.template,
        nextRunDate: '2027-03-20',
        recipientName: 'Tischlerei Holzwerk GmbH',
        grossCents: 59_50,
      },
    ],
    upcomingDays: 30,
    guard: {
      year: 2027,
      isFoundingYear: false,
      turnoverCents: 21_000_00,
      previousYearTurnoverCents: 18_000_00,
      previousYearOverLimit: false,
      gauges: [
        {
          kind: 'next_year',
          limitCents: 25_000_00,
          percent: 84,
          level: 'near_80',
          projectedCents: 84_000_00,
          projectedLevel: 'exceeded',
        },
        {
          kind: 'current_year',
          limitCents: 100_000_00,
          percent: 21,
          level: 'ok',
          projectedCents: 84_000_00,
          projectedLevel: 'ok',
        },
      ],
      level: 'near_80',
    },
    ...overrides,
  };
}

export const workItems: WorkItem[] = [
  {
    key: 'invoices.overdue:1',
    kind: 'invoice_overdue',
    severity: 'urgent',
    title: 'Rechnung RE-2027-001 ist seit 41 Tagen überfällig',
    detail: '595,00 € offen',
    href: '/invoices/01939c4e-0000-7000-8000-0000000000f1',
    dueDate: '2027-01-23',
  },
  {
    key: 'allocation.transactions',
    kind: 'transactions_unallocated',
    severity: 'warning',
    title: '4 Zahlungen sind noch keinem Beleg zugeordnet',
    href: '/allocation',
    count: 4,
  },
  {
    key: 'invoices.drafts',
    kind: 'invoice_drafts',
    severity: 'info',
    title: '2 Rechnungsentwürfe sind noch offen',
    href: '/invoices?tab=draft',
    count: 2,
  },
];

export const auditEntry = (n: number, overrides: Partial<AuditEntry> = {}): AuditEntry => ({
  id: `01939c4e-0000-7000-8000-00000000${String(n).padStart(4, '0')}`,
  seq: n,
  occurredAt: '2027-03-04T08:14:00.000Z',
  actor: { kind: 'user', name: 'Jana Petersen' },
  action: 'invoice.finalized',
  entity: { type: 'invoice', id: ID.entity },
  summary: 'Rechnung RE-2027-002 festgeschrieben',
  ...overrides,
});

export type Backend = {
  readonly overview?: (call: RecordedCall) => Response;
  readonly work?: (call: RecordedCall) => Response;
  readonly audit?: (call: RecordedCall) => Response;
  /** The signed-in member's role; without it there is no session (nothing role-bound shows). */
  readonly role?: WorkspaceRole;
  /** `POST /audit/verify`. */
  readonly verify?: (call: RecordedCall) => Response;
  /** The card "Rücklage" of the tax-reserve module; off unless a test switches it on. */
  readonly reserve?: (call: RecordedCall) => Response;
};

export function backend(options: Backend = {}) {
  const calls: RecordedCall[] = [];
  const reply = (call: RecordedCall, url: URL): Response => {
    if (url.pathname === '/api/v1/dashboard') return options.overview?.(call) ?? json(dashboard());
    if (url.pathname === '/api/v1/dashboard/work-items') {
      return options.work?.(call) ?? json({ items: workItems });
    }
    if (url.pathname === '/api/v1/tax-reserve') {
      return options.reserve?.(call) ?? json({ enabled: false, year: 2027 });
    }
    if (url.pathname === '/api/v1/session' && options.role !== undefined) {
      return json({
        user: {
          id: '0190a000-0000-7000-8000-000000000001',
          name: 'Jana Petersen',
          email: 'jana@billjack.example',
          initials: 'JP',
          locale: 'de-DE',
          isInstanceAdmin: false,
          twoFactorEnabled: true,
        },
        activeWorkspace: {
          id: '0190a000-0000-7000-8000-000000000011',
          name: 'Nordlicht',
          role: options.role,
        },
        workspaces: [],
      });
    }
    if (url.pathname === '/api/v1/audit/verify' && call.method === 'POST') {
      return options.verify?.(call) ?? json({ ok: true, entries: 2 });
    }
    if (url.pathname === '/api/v1/audit') {
      return options.audit?.(call) ?? json({ items: [auditEntry(1), auditEntry(2)] });
    }
    return failure(500);
  };
  const fetchLike: FetchLike = (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const call: RecordedCall = { url: url.href, method: (init?.method ?? 'GET').toUpperCase() };
    calls.push(call);
    return Promise.resolve(reply(call, url));
  };
  return { fetch: fetchLike, calls };
}

export type Network = ReturnType<typeof backend>;

export const callsTo = (network: Network, pattern: RegExp) =>
  network.calls.filter((call) => pattern.test(new URL(call.url).pathname));

export async function renderDashboard(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/', DashboardPage),
      page('/work', WorkPage),
      page('/history', HistoryPage),
      page('/invoices', () => <h1>Rechnungen</h1>),
      page('/invoices/new', () => <h1>Neue Rechnung</h1>),
      page('/invoices/$invoiceId', () => <h1>Rechnung</h1>),
      page('/allocation', () => <h1>Zuordnung</h1>),
      page('/bank', () => <h1>Bank</h1>),
    ]),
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
