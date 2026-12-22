// Helpers for the page tests of the inbox: a scripted server, a router with the page and invented
// data. The error answers are those of the API's integration test. Not imported by app code.
import type { InboxItem, InboxItemPage, WorkspaceRole } from '@billjack/contracts';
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
import { Toaster, TooltipProvider } from '../../ui/index.ts';
import { InboxPage } from './InboxPage.tsx';

export type RecordedCall = { url: string; method: string; body: unknown };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const NOW = '2027-03-05T09:30:00.000Z';
let counter = 0;

export function item(overrides: Partial<InboxItem> = {}): InboxItem {
  counter += 1;
  const suffix = String(counter).padStart(3, '0');
  return {
    id: `0190a000-0000-7000-8000-000000007${suffix}`,
    state: 'draft',
    fileName: 'rechnung.pdf',
    sizeBytes: 24_000,
    skipReason: null,
    fileId: `0190a000-0000-7000-8000-000000008${suffix}`,
    receiptId: `0190a000-0000-7000-8000-000000009${suffix}`,
    eInvoice: null,
    findings: [],
    aiReading: null,
    bankCheck: null,
    message: {
      id: '0190a000-0000-7000-8000-000000006001',
      fromAddress: 'rechnung@druckerei.billjack.example',
      knownSender: true,
      subject: 'Ihre Rechnung DM-2027-0142',
      sentAt: '2027-03-05T08:00:00.000Z',
      receivedAt: NOW,
      folder: 'INBOX',
    },
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly items?: readonly InboxItem[];
  readonly counts?: InboxItemPage['counts'];
  readonly dismiss?: (id: string) => Response;
  readonly confirmBank?: (id: string) => Response;
  readonly fail?: boolean;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const calls: RecordedCall[] = [];
  const items = options.items ?? [item()];

  const reply = (call: RecordedCall, url: URL): Response => {
    const path = url.pathname;
    if (path === '/api/v1/session') {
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
        activeWorkspace: { id: '0190a000-0000-7000-8000-000000000011', name: 'Nordlicht', role },
        workspaces: [],
      });
    }
    if (path === '/api/v1/inbox/items' && call.method === 'GET') {
      if (options.fail) {
        return json({ error: { code: 'INTERNAL', message: 'x', requestId: 'req-1' } }, 500);
      }
      const view = url.searchParams.get('view') ?? 'open';
      const visible = items.filter((entry) =>
        view === 'open'
          ? ['pending', 'draft', 'failed'].includes(entry.state)
          : view === 'skipped'
            ? entry.state === 'skipped'
            : view === 'done'
              ? ['finalized', 'discarded'].includes(entry.state)
              : true,
      );
      return json({
        items: visible,
        counts: options.counts ?? { open: visible.length, skipped: 0, done: 0 },
      });
    }
    const dismiss = /^\/api\/v1\/inbox\/items\/([^/]+)\/dismiss$/u.exec(path);
    if (dismiss && call.method === 'POST') {
      const id = dismiss[1] ?? '';
      if (options.dismiss) return options.dismiss(id);
      const found = items.find((entry) => entry.id === id) ?? item();
      return json({ item: { ...found, state: 'discarded', receiptId: null } });
    }
    const confirmBank = /^\/api\/v1\/inbox\/items\/([^/]+)\/confirm-bank-details$/u.exec(path);
    if (confirmBank && call.method === 'POST') {
      const id = confirmBank[1] ?? '';
      if (options.confirmBank) return options.confirmBank(id);
      const found = items.find((entry) => entry.id === id) ?? item();
      return json({
        item: {
          ...found,
          bankCheck: found.bankCheck ? { ...found.bankCheck, confirmedAt: NOW } : null,
        },
      });
    }
    return json({ error: { code: 'NOT_FOUND', message: 'x', requestId: 'req-1' } }, 404);
  };

  const fetchLike: FetchLike = (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const raw = init?.body;
    const call: RecordedCall = {
      url: url.href,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
    };
    calls.push(call);
    return Promise.resolve(reply(call, url));
  };

  return { fetch: fetchLike, calls };
}

export type Network = ReturnType<typeof backend>;

export const callsTo = (network: Network, method: string, pattern: RegExp) =>
  network.calls.filter(
    (call) => call.method === method && pattern.test(new URL(call.url).pathname),
  );

export async function renderInbox(network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/receipts/inbox', InboxPage),
      page('/receipts/$receiptId', () => <h1>Beleg</h1>),
      page('/settings/inbox', () => <h1>Posteingang</h1>),
    ]),
    history: createMemoryHistory({ initialEntries: ['/receipts/inbox'] }),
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
  await screen.findByRole('heading', { level: 1, name: 'Eingang' });
  return { network, router };
}
