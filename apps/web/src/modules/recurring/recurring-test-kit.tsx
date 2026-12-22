// Helpers for the page tests of the recurring module: a scripted server, a router with the
// module's routes and an invented template with its runs. Not imported by app code.
import {
  DEFAULT_LAYOUT_SETTINGS,
  type RecurringListItem,
  type RecurringRun,
  type RecurringTemplate,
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
import { RecurringDetailPage } from './RecurringDetailPage.tsx';
import { RecurringEditorPage } from './RecurringEditorPage.tsx';
import { RecurringListPage } from './RecurringListPage.tsx';

export type RecordedCall = { url: string; method: string; body: unknown };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** The error shape of the API (`{ error: { code, message, requestId, details? } }`). */
export function apiFailure(status: number, code: string, details?: unknown): Response {
  return json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );
}

export const ID = {
  template: '01939c4e-0000-7000-8000-000000000a01',
  contact: '01939c4e-0000-7000-8000-000000000001',
  invoice: '01939c4e-0000-7000-8000-000000000b01',
  draft: '01939c4e-0000-7000-8000-000000000b02',
  runCreated: '01939c4e-0000-7000-8000-000000000c01',
  runDue: '01939c4e-0000-7000-8000-000000000c02',
  runBlocked: '01939c4e-0000-7000-8000-000000000c03',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';

/** Hosting Plan M, 59,99 € on the last day of every month since 31.01.2027. */
export const template: RecurringTemplate = {
  id: ID.template,
  status: 'active',
  revision: 3,
  contactId: ID.contact,
  content: {
    recipient: {
      name: 'Tischlerei Holzwerk GmbH',
      contactPerson: null,
      addressLines: ['Werftstraße 8', '24143 Kiel'],
      country: 'DE',
      vatId: null,
      number: '1001',
    },
    placeOfSupply: 'DE',
    paymentTermDays: 14,
    reference: null,
    subject: 'Hosting Plan M',
    headerText: 'Leistungszeitraum: {{document.service_period}}',
    footerText: null,
    items: [
      {
        productId: null,
        name: 'Hosting Plan M',
        description: null,
        quantityMilli: 1000,
        unit: 'Monat',
        unitPriceCents: 5999,
        discount: null,
      },
    ],
    totalDiscount: null,
  },
  schedule: {
    intervalCount: 1,
    intervalUnit: 'month',
    startDate: '2027-01-31',
    endDate: null,
    servicePeriodRule: 'calendar_month',
  },
  automation: 'finalize_and_send',
  mail: null,
  grossCents: 5999,
  monthlyCents: 5999,
  nextRunDate: '2027-03-31',
  lastPeriodStart: '2027-02-28',
  billedUntil: '2027-02-28',
  upcoming: [
    { date: '2027-03-31', servicePeriodStart: '2027-03-01', servicePeriodEnd: '2027-03-31' },
    { date: '2027-04-30', servicePeriodStart: '2027-04-01', servicePeriodEnd: '2027-04-30' },
  ],
  autoSendReady: true,
  billingEmailMissing: false,
  pausedAt: null,
  endedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

const run = (overrides: Partial<RecurringRun>): RecurringRun => ({
  id: ID.runCreated,
  templateId: ID.template,
  periodStart: '2027-01-31',
  servicePeriodStart: '2027-01-01',
  servicePeriodEnd: '2027-01-31',
  status: 'created',
  outcome: 'queued',
  issue: null,
  errorCode: null,
  caughtUp: false,
  trigger: 'schedule',
  invoiceId: ID.invoice,
  invoiceNumber: 'RE-2044',
  invoiceStatus: 'open',
  mailMessageId: '01939c4e-0000-7000-8000-000000000d01',
  createdAt: NOW,
  completedAt: NOW,
  acknowledgedAt: null,
  ...overrides,
});

/** Newest first, as the server answers: a blocked send (made up later), a sent one. */
export const runs: RecurringRun[] = [
  run({
    id: ID.runBlocked,
    periodStart: '2027-02-28',
    servicePeriodStart: '2027-02-01',
    servicePeriodEnd: '2027-02-28',
    outcome: 'draft',
    issue: 'send_blocked',
    errorCode: 'RECURRING_AUTO_SEND_NOT_POSSIBLE',
    caughtUp: true,
    invoiceId: ID.draft,
    invoiceNumber: null,
    invoiceStatus: 'draft',
    mailMessageId: null,
  }),
  run({}),
];

export const listItemOf = (item: RecurringTemplate): RecurringListItem => ({
  id: item.id,
  status: item.status,
  contactId: item.contactId,
  recipientName: item.content.recipient?.name ?? null,
  subject: item.content.subject,
  intervalCount: item.schedule.intervalCount,
  intervalUnit: item.schedule.intervalUnit,
  startDate: item.schedule.startDate,
  endDate: item.schedule.endDate,
  automation: item.automation,
  nextRunDate: item.nextRunDate,
  grossCents: item.grossCents,
  monthlyCents: item.monthlyCents,
  dueCount: 0,
  attentionCount: 1,
  updatedAt: item.updatedAt,
});

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly templates?: readonly RecurringTemplate[];
  /** Answer of `POST /recurring` and `PUT /recurring/:id`; default: the saved template. */
  readonly save?: (call: RecordedCall) => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const stored = new Map((options.templates ?? [template]).map((t) => [t.id, t]));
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
    if (path === '/api/v1/invoices/editor-context') {
      return json({
        issuer: {
          name: 'Nordlicht Webstudio',
          nameAddition: null,
          owner: 'Jana Petersen',
          legalForm: null,
          addressLines: ['Musterweg 12', '24103 Kiel'],
          country: 'DE',
          phone: null,
          email: 'jana@billjack.example',
          website: null,
          taxNumber: '12/345/67890',
          vatId: null,
          bank: null,
          logoFileId: null,
          smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
        },
        layout: { ...DEFAULT_LAYOUT_SETTINGS },
        taxMode: 'small_business',
        companyMissing: [],
        numberPreview: 'RE-2051',
        defaultPaymentTermDays: 14,
      });
    }
    if (path === '/api/v1/invoices/contact-defaults') {
      return json({
        recipient: template.content.recipient,
        paymentTermDays: 14,
        placeOfSupply: 'DE',
        greeting: 'Sehr geehrte Damen und Herren',
        email: 'buchhaltung@holzwerk.example',
      });
    }
    if (path === '/api/v1/settings/units') {
      return json({ items: [{ id: '01939c4e-0000-7000-8000-000000000e02', label: 'Monat' }] });
    }
    if (path === '/api/v1/contacts') {
      return json({
        items: [],
        counts: { all: 0, customer: 0, supplier: 0, partner: 0, lead: 0 },
      });
    }
    if (path === `/api/v1/contacts/${ID.contact}`) {
      return json({ id: ID.contact, displayName: 'Tischlerei Holzwerk GmbH' });
    }
    if (path === '/api/v1/recurring' && call.method === 'GET') {
      return json({ items: [...stored.values()].map(listItemOf) });
    }
    if (path === '/api/v1/recurring/summary') {
      return json({
        counts: { all: stored.size, active: stored.size, paused: 0, due: 0, ended: 0 },
        monthlyCents: 5999,
      });
    }
    if (path === '/api/v1/recurring' && call.method === 'POST') {
      return options.save?.(call) ?? json({ ...template, id: ID.template }, 201);
    }
    const action = /^\/api\/v1\/recurring\/runs\/([^/]+)\/([a-z]+)$/.exec(path);
    if (action && call.method === 'POST') {
      const found = runs.find((candidate) => candidate.id === action[1]);
      if (!found) return apiFailure(404, 'NOT_FOUND');
      return json({ ...found, acknowledgedAt: NOW });
    }
    const one = /^\/api\/v1\/recurring\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (one) {
      const found = stored.get(one[1] ?? '');
      if (!found) return apiFailure(404, 'NOT_FOUND');
      if (one[2] === undefined && call.method === 'GET') return json(found);
      if (one[2] === undefined && call.method === 'PUT') {
        return options.save?.(call) ?? json({ ...found, revision: found.revision + 1 });
      }
      if (one[2] === '/runs') return json({ items: runs });
      if (one[2] === '/pause') return json({ ...found, status: 'paused', upcoming: [] });
      if (one[2] === '/end') {
        return json({ ...found, status: 'ended', nextRunDate: null, upcoming: [] });
      }
      if (one[2] === '/generate') {
        return json({ ...runs[1], id: ID.runDue, trigger: 'manual', outcome: 'draft' }, 201);
      }
    }
    return apiFailure(500, 'INTERNAL');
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

export async function renderRecurring(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/recurring', RecurringListPage),
      page('/recurring/new', RecurringEditorPage),
      page('/recurring/$templateId', RecurringDetailPage),
      page('/recurring/$templateId/edit', RecurringEditorPage),
      page('/invoices/$invoiceId', () => <h1>Rechnung</h1>),
      page('/invoices/$invoiceId/edit', () => <h1>Entwurf</h1>),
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
