// Helpers for the page tests of dunning: a scripted server, a router with the module's pages and
// invented data. Not imported by app code.
import {
  DEFAULT_DUNNING_LEVELS,
  type DunningCandidate,
  type DunningNotice,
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
import { render, screen } from '@testing-library/react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { TooltipProvider } from '../../ui/index.ts';
import { DunningPage } from './DunningPage.tsx';
import { DunningSettingsPage } from './DunningSettingsPage.tsx';
import { InvoiceDunningCard } from './InvoiceDunningCard.tsx';

export type RecordedCall = { url: string; method: string; body: unknown };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const ID = {
  invoice: '01939c4e-0000-7000-8000-000000000b01',
  contact: '01939c4e-0000-7000-8000-000000000001',
  notice: '01939c4e-0000-7000-8000-000000000d01',
  file: '01939c4e-0000-7000-8000-000000000e01',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';

export function candidate(overrides: Partial<DunningCandidate> = {}): DunningCandidate {
  return {
    invoiceId: ID.invoice,
    number: 'RE-1001',
    contactId: ID.contact,
    recipientName: 'Tischlerei Holzwerk GmbH',
    invoiceDate: '2027-02-10',
    dueDate: '2027-02-24',
    daysOverdue: 9,
    openCents: 40_000,
    lastLevel: null,
    lastNoticeDate: null,
    deadlineRunsUntil: null,
    suggestedLevel: 1,
    ...overrides,
  };
}

export function notice(overrides: Partial<DunningNotice> = {}): DunningNotice {
  return {
    id: ID.notice,
    invoiceId: ID.invoice,
    invoiceNumber: 'RE-1001',
    contactId: ID.contact,
    level: 1,
    levelName: 'Zahlungserinnerung',
    noticeDate: '2027-03-05',
    dueDate: '2027-02-24',
    daysOverdue: 9,
    paymentDeadline: '2027-03-12',
    openCents: 40_000,
    feeCents: 0,
    interestCents: 0,
    totalCents: 40_000,
    subject: 'Zahlungserinnerung zur Rechnung RE-1001',
    letterText: 'Guten Tag, die Rechnung ist noch offen.',
    mailBody: 'Guten Tag,\n\nanbei eine freundliche Erinnerung.',
    pdf: {
      id: ID.file,
      name: 'Zahlungserinnerung RE-1001.pdf',
      mime: 'application/pdf',
      sizeBytes: 20_000,
      sha256: 'a'.repeat(64),
      createdAt: NOW,
    },
    sentAt: null,
    createdAt: NOW,
    ...overrides,
  };
}

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly candidates?: readonly DunningCandidate[];
  readonly notices?: readonly DunningNotice[];
  readonly isDefault?: boolean;
  readonly create?: () => Response;
  /** Whether the customer is a business (R-MAHN-01); default: a business. */
  readonly customerIsBusiness?: boolean;
};

/** The customer of the invoice, as `GET /contacts/:id` answers it. */
export function customer(isBusiness: boolean) {
  return {
    id: ID.contact,
    number: 'K-1001',
    kind: isBusiness ? 'organization' : 'person',
    roles: ['customer'],
    displayName: isBusiness ? 'Tischlerei Holzwerk GmbH' : 'Mira Sommer',
    salutation: null,
    title: null,
    firstName: isBusiness ? null : 'Mira',
    lastName: isBusiness ? null : 'Sommer',
    nameAddition: null,
    organizationName: isBusiness ? 'Tischlerei Holzwerk GmbH' : null,
    parentOrganization: null,
    position: null,
    formOfAddress: 'formal',
    paymentTermDays: null,
    isBusiness,
    vatId: null,
    notes: null,
    customFields: {},
    addresses: [],
    channels: [],
    bankAccounts: [],
    archivedAt: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const calls: RecordedCall[] = [];

  const reply = (call: RecordedCall, url: URL): Response => {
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
    if (path === '/api/v1/dunning/settings' && call.method === 'GET') {
      return json({
        levels: DEFAULT_DUNNING_LEVELS,
        isDefault: options.isDefault ?? true,
        updatedAt: options.isDefault === false ? NOW : null,
      });
    }
    if (path === '/api/v1/dunning/settings' && call.method === 'PUT') {
      const body = call.body as { levels: unknown };
      return json({ levels: body.levels, isDefault: false, updatedAt: NOW });
    }
    if (path === '/api/v1/dunning/candidates') {
      return json({ items: options.candidates ?? [candidate()] });
    }
    if (path === '/api/v1/dunning/notices' && call.method === 'GET') {
      return json({ items: options.notices ?? [] });
    }
    if (path === '/api/v1/dunning/notices' && call.method === 'POST') {
      return options.create ? options.create() : json(notice(), 201);
    }
    if (path === `/api/v1/contacts/${ID.contact}`) {
      return json(customer(options.customerIsBusiness ?? true));
    }
    if (path === '/api/v1/delivery/compose') {
      return json({
        entity: { type: 'dunning_notice', id: ID.notice },
        blockers: [],
        from: { name: 'Nordlicht Webstudio', email: 'hallo@billjack.example' },
        to: ['buchhaltung@holzwerk.example'],
        cc: [],
        bcc: [],
        subject: 'Zahlungserinnerung zur Rechnung RE-1001',
        body: 'Guten Tag,\n\nanbei eine freundliche Erinnerung.',
        missingPlaceholders: [],
        attachment: { name: 'Zahlungserinnerung RE-1001.pdf', sizeBytes: 20_000 },
      });
    }
    return json({ error: { code: 'INTERNAL', message: 'x', requestId: 'req-1' } }, 500);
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

function CardPage() {
  return (
    <>
      <h1>Rechnung</h1>
      <InvoiceDunningCard invoiceId={ID.invoice} number="RE-1001" openCents={40_000} overdue />
    </>
  );
}

export async function renderDunning(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/dunning', DunningPage),
      page('/settings/dunning', DunningSettingsPage),
      page('/invoice-card', CardPage),
      page('/invoices/$invoiceId', () => <h1>Rechnung</h1>),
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
