// Helpers for the page tests of the invoices module: a scripted server (session, invoices,
// editor context, check, finalize), a router with the module's routes and invented invoices.
// Not imported by app code.
import {
  DEFAULT_LAYOUT_SETTINGS,
  type Invoice,
  type InvoiceCheck,
  type InvoiceContactDefaults,
  type InvoiceDraftContent,
  type InvoiceEditorContext,
  type InvoiceListItem,
  type WorkspaceRole,
} from '@billjack/contracts';
import { addDays } from '@billjack/domain';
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
import { today } from './dates.ts';
import { InvoiceDetailPage } from './InvoiceDetailPage.tsx';
import { InvoiceEditorPage } from './InvoiceEditorPage.tsx';
import { InvoicesPage } from './InvoicesPage.tsx';
import { NewInvoicePage } from './NewInvoicePage.tsx';

export type RecordedCall = { url: string; method: string; body: unknown; headers: Headers };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function apiFailure(status: number, code: string, details?: unknown): Response {
  return json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );
}

export const ID = {
  draft: '01939c4e-0000-7000-8000-000000000a01',
  open: '01939c4e-0000-7000-8000-000000000a02',
  overdue: '01939c4e-0000-7000-8000-000000000a03',
  sonnenkorn: '01939c4e-0000-7000-8000-000000000001',
  albers: '01939c4e-0000-7000-8000-000000000002',
  product: '01939c4e-0000-7000-8000-000000000b01',
  created: '01939c4e-0000-7000-8000-0000000000ff',
} as const;

const NOW = '2027-06-14T09:30:00.000Z';
/** The fixtures hang on today's date, so "seit 12 Tagen" holds whenever the test runs. */
export const TODAY = today();

const recipient = {
  name: 'Bäckerei Sonnenkorn',
  contactPerson: 'Tobias Lenz',
  addressLines: ['Marktgasse 3', '24103 Kiel'],
  country: 'DE',
  vatId: null,
  number: '1001',
} as const;

export const sonnenkornDefaults: InvoiceContactDefaults = {
  recipient: { ...recipient, addressLines: [...recipient.addressLines] },
  paymentTermDays: 30,
  placeOfSupply: 'DE',
  greeting: 'Guten Tag Herr Lenz',
  email: 'rechnung@sonnenkorn.billjack.example',
};

export const albersDefaults: InvoiceContactDefaults = {
  recipient: {
    name: 'Praxis Dr. Albers',
    contactPerson: null,
    addressLines: ['Lindenallee 21', '24105 Kiel'],
    country: 'DE',
    vatId: null,
    number: '1002',
  },
  paymentTermDays: 14,
  placeOfSupply: 'DE',
  greeting: 'Guten Tag Frau Dr. Albers',
  email: null,
};

const base = {
  kind: 'invoice',
  isOverdue: false,
  taxableDomestic: true,
  headerTextResolved: null,
  footerTextResolved: null,
  subtotalCents: 0,
  totalDiscount: null,
  totalDiscountCents: 0,
  netCents: 0,
  taxCents: 0,
  grossCents: 0,
  openCents: 0,
  currency: 'EUR',
  taxMode: null,
  issuer: null,
  correction: null,
  recurringTemplateId: null,
  recurringPeriodStart: null,
  paymentCode: true,
  finalizedAt: null,
  pdf: null,
  firstSentAt: null,
  createdAt: NOW,
  updatedAt: NOW,
} as const;

/** A fresh draft with a recipient and one position. */
export const draftInvoice: Invoice = {
  ...base,
  id: ID.draft,
  status: 'draft',
  number: null,
  revision: 1,
  contactId: ID.sonnenkorn,
  recipient: sonnenkornDefaults.recipient,
  placeOfSupply: 'DE',
  invoiceDate: TODAY,
  serviceDate: null,
  servicePeriodStart: '2027-06-01',
  servicePeriodEnd: '2027-06-30',
  paymentTermDays: 30,
  dueDate: addDays(TODAY, 30),
  reference: null,
  subject: 'Wartung & Hosting Juni 2027',
  headerText: null,
  footerText: null,
  items: [
    {
      id: '01939c4e-0000-7000-8000-000000000c01',
      position: 1,
      productId: null,
      name: 'Wartung & Hosting Basic',
      description: 'Juni 2027',
      quantityMilli: 1000,
      unit: 'Monat',
      unitPriceCents: 3999,
      discount: null,
      discountCents: 0,
      taxCode: 'KU19',
      taxRateBp: 0,
      netCents: 3999,
      taxCents: 0,
      grossCents: 3999,
    },
  ],
};

export const finalizedInvoice: Invoice = {
  ...draftInvoice,
  id: ID.open,
  status: 'open',
  number: 'RE-2044',
  revision: 3,
  subtotalCents: 3999,
  netCents: 3999,
  grossCents: 3999,
  openCents: 3999,
  headerTextResolved: 'Guten Tag Herr Lenz, vielen Dank für Ihren Auftrag.',
  footerTextResolved: 'Mit freundlichen Grüßen',
  taxMode: 'small_business',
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
    bank: {
      bankName: 'Musterbank',
      iban: 'DE89370400440532013000',
      bic: null,
      holder: 'Jana Petersen',
    },
    logoFileId: null,
    taxStatus: {
      periodId: '01939c4e-0000-7000-8000-000000000f01',
      regime: 'small_business',
      incomeType: 'freelance',
    },
    smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
  },
  finalizedAt: '2027-06-14T09:12:00.000Z',
  pdf: {
    id: '01939c4e-0000-7000-8000-000000000d01',
    name: 'RE-2044.pdf',
    mime: 'application/pdf',
    sizeBytes: 84_000,
    sha256: 'a'.repeat(64),
    createdAt: NOW,
  },
};

export const overdueInvoice: Invoice = {
  ...finalizedInvoice,
  id: ID.overdue,
  number: 'RE-2046',
  isOverdue: true,
  invoiceDate: addDays(TODAY, -26),
  dueDate: addDays(TODAY, -12),
};

const listItemOf = (invoice: Invoice): InvoiceListItem => ({
  id: invoice.id,
  kind: invoice.kind,
  status: invoice.status,
  isOverdue: invoice.isOverdue,
  number: invoice.number,
  contactId: invoice.contactId,
  recipientName: invoice.recipient?.name ?? null,
  subject: invoice.subject,
  invoiceDate: invoice.invoiceDate,
  dueDate: invoice.dueDate,
  grossCents: invoice.grossCents,
  openCents: invoice.openCents,
  finalizedAt: invoice.finalizedAt,
  firstSentAt: invoice.firstSentAt,
  updatedAt: invoice.updatedAt,
});

export const editorContext: InvoiceEditorContext = {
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
    bank: {
      bankName: 'Musterbank',
      iban: 'DE89370400440532013000',
      bic: null,
      holder: 'Jana Petersen',
    },
    logoFileId: null,
    smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
  },
  layout: { ...DEFAULT_LAYOUT_SETTINGS },
  taxMode: 'small_business',
  companyMissing: [],
  numberPreview: 'RE-2045',
  defaultPaymentTermDays: 14,
};

export const readyCheck: InvoiceCheck = {
  ready: true,
  findings: [],
  numberPreview: 'RE-2045',
  threshold: {
    year: 2027,
    receivedCents: 1_000_000,
    openCents: 100_000,
    thisInvoiceCents: 100_000,
    totalCents: 1_200_000,
    limitCents: 10_000_000,
    level: 'ok',
  },
  billingEmail: 'rechnung@sonnenkorn.billjack.example',
};

/** What a `PUT` stores: the content goes onto the invoice, the revision counts up. */
export function applyContent(invoice: Invoice, content: InvoiceDraftContent): Invoice {
  return {
    ...invoice,
    revision: invoice.revision + 1,
    contactId: content.contactId,
    recipient: content.recipient,
    placeOfSupply: content.placeOfSupply,
    invoiceDate: content.invoiceDate,
    serviceDate: content.serviceDate,
    servicePeriodStart: content.servicePeriodStart,
    servicePeriodEnd: content.servicePeriodEnd,
    paymentTermDays: content.paymentTermDays,
    reference: content.reference,
    subject: content.subject,
    headerText: content.headerText,
    footerText: content.footerText,
    totalDiscount: content.totalDiscount,
    items: content.items.map((item, index) => ({
      id: `01939c4e-0000-7000-8000-0000000001${String(index).padStart(2, '0')}`,
      position: index + 1,
      productId: item.productId,
      name: item.name,
      description: item.description,
      quantityMilli: item.quantityMilli,
      unit: item.unit,
      unitPriceCents: item.unitPriceCents,
      discount: item.discount,
      discountCents: 0,
      taxCode: 'KU19',
      taxRateBp: 0,
      netCents: 0,
      taxCents: 0,
      grossCents: 0,
    })),
  };
}

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly invoices?: readonly Invoice[];
  /** Answers `GET /invoices`; default: every invoice. */
  readonly list?: (query: URLSearchParams) => Response;
  readonly summary?: (query: URLSearchParams) => Response;
  readonly context?: Partial<InvoiceEditorContext>;
  /** Answers `PUT /invoices/:id`; default: stores the content. */
  readonly put?: (
    call: RecordedCall,
    stored: Invoice,
    content: InvoiceDraftContent,
  ) => Response | Promise<Response>;
  readonly check?: (invoice: Invoice) => Response;
  readonly finalize?: (call: RecordedCall, invoice: Invoice) => Response;
  readonly defaults?: Readonly<Record<string, InvoiceContactDefaults>>;
  readonly contacts?: readonly { id: string; displayName: string; number: string | null }[];
  /** Answers every other call. */
  readonly other?: (call: RecordedCall, path: string) => Response;
};

export const summaryOf = (invoices: readonly Invoice[]) => ({
  counts: {
    all: invoices.length,
    draft: invoices.filter((invoice) => invoice.status === 'draft').length,
    open: invoices.filter((invoice) => invoice.status === 'open').length,
    overdue: invoices.filter((invoice) => invoice.isOverdue).length,
    partially_paid: 0,
    paid: 0,
    cancelled: 0,
  },
  openCents: invoices.reduce((sum, invoice) => sum + invoice.openCents, 0),
  overdueCents: invoices
    .filter((invoice) => invoice.isOverdue)
    .reduce((sum, invoice) => sum + invoice.openCents, 0),
});

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const stored = new Map<string, Invoice>(
    (options.invoices ?? [draftInvoice, finalizedInvoice, overdueInvoice]).map((invoice) => [
      invoice.id,
      invoice,
    ]),
  );
  const calls: RecordedCall[] = [];
  const defaults = options.defaults ?? {
    [ID.sonnenkorn]: sonnenkornDefaults,
    [ID.albers]: albersDefaults,
  };
  const contacts = options.contacts ?? [
    { id: ID.sonnenkorn, displayName: 'Bäckerei Sonnenkorn', number: 'K-1001' },
    { id: ID.albers, displayName: 'Praxis Dr. Albers', number: 'K-1002' },
  ];

  const fetchLike: FetchLike = (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const raw = init?.body;
    const call: RecordedCall = {
      url: url.href,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    return Promise.resolve(reply(call, url));
  };

  const reply = (call: RecordedCall, url: URL): Response | Promise<Response> => {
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
    if (path === '/api/v1/invoices/summary') {
      return options.summary?.(url.searchParams) ?? json(summaryOf([...stored.values()]));
    }
    if (path === '/api/v1/invoices/editor-context') {
      return json({ ...editorContext, ...options.context });
    }
    if (path === '/api/v1/invoices/contact-defaults') {
      const found = defaults[url.searchParams.get('contactId') ?? ''];
      return found ? json(found) : apiFailure(404, 'NOT_FOUND');
    }
    if (path === '/api/v1/invoices' && call.method === 'GET') {
      return (
        options.list?.(url.searchParams) ?? json({ items: [...stored.values()].map(listItemOf) })
      );
    }
    if (path === '/api/v1/invoices' && call.method === 'POST') {
      stored.set(ID.created, {
        ...draftInvoice,
        id: ID.created,
        contactId: null,
        recipient: null,
        items: [],
      });
      return json(stored.get(ID.created), 201);
    }
    if (path === '/api/v1/contacts' && call.method === 'GET') {
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const items = contacts
        .filter((contact) => contact.displayName.toLowerCase().includes(q))
        .map((contact) => ({
          ...contact,
          kind: 'organization',
          roles: ['customer'],
          city: 'Kiel',
          billingEmail: null,
          archived: false,
        }));
      return json({
        items,
        counts: { all: items.length, customer: items.length, supplier: 0, partner: 0, lead: 0 },
      });
    }
    const contact = /^\/api\/v1\/contacts\/([^/]+)$/.exec(path);
    if (contact && call.method === 'GET') {
      const found = contacts.find((candidate) => candidate.id === contact[1]);
      return found ? json(found) : apiFailure(404, 'NOT_FOUND');
    }
    if (path === '/api/v1/products') {
      return json({
        items: [
          {
            id: ID.product,
            number: null,
            kind: 'service',
            name: 'Hosting Plan S',
            description: 'Halbjahr',
            unit: 'Halbjahr',
            priceCents: 12_000,
            internalNote: null,
            archivedAt: null,
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      });
    }
    if (path === '/api/v1/settings/units') {
      return json({
        items: [
          { id: '01939c4e-0000-7000-8000-000000000e01', label: 'Stunden' },
          { id: '01939c4e-0000-7000-8000-000000000e02', label: 'Monat' },
        ],
      });
    }
    const one = /^\/api\/v1\/invoices\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (one) {
      const invoice = stored.get(one[1] ?? '');
      if (!invoice) return apiFailure(404, 'NOT_FOUND');
      if (one[2] === undefined && call.method === 'GET') return json(invoice);
      if (one[2] === undefined && call.method === 'PUT') {
        const body = call.body as { revision: number; content: InvoiceDraftContent };
        if (options.put) return options.put(call, invoice, body.content);
        const next = applyContent(invoice, body.content);
        stored.set(invoice.id, next);
        return json(next);
      }
      if (one[2] === '/check') return options.check?.(invoice) ?? json(readyCheck);
      if (one[2] === '/finalize') {
        if (options.finalize) return options.finalize(call, invoice);
        const final = { ...finalizedInvoice, id: invoice.id, number: 'RE-2045' };
        stored.set(invoice.id, final);
        return json(final);
      }
      if (one[2] === undefined && call.method === 'DELETE') {
        stored.delete(invoice.id);
        return new Response(null, { status: 204 });
      }
    }
    if (options.other) return options.other(call, path);
    // The corrections card of the detail page: none by default.
    if (path === '/api/v1/corrections' && call.method === 'GET') return json({ items: [] });
    // The delivery log of the detail page: nothing sent by default.
    if (path === '/api/v1/delivery/messages' && call.method === 'GET') return json({ items: [] });
    // The timeline of the detail page: nothing happened by default.
    if (path === '/api/v1/activities' && call.method === 'GET')
      return json({ items: [], total: 0 });
    return apiFailure(500, 'INTERNAL');
  };

  return { fetch: fetchLike, calls, stored };
}

export type Network = ReturnType<typeof backend>;

export async function renderInvoices(
  initialPath: string,
  network: Network = backend(),
  delay = 20,
) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    path: '/invoices',
    component: InvoicesPage,
  });
  const fresh = createRoute({
    getParentRoute: () => root,
    path: '/invoices/new',
    component: NewInvoicePage,
  });
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/invoices/$invoiceId',
    component: InvoiceDetailPage,
  });
  const editor = createRoute({
    getParentRoute: () => root,
    path: '/invoices/$invoiceId/edit',
    component: () => <InvoiceEditorPage autosaveDelayMs={delay} />,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, fresh, detail, editor]),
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

/** The `PUT` calls of the editor, in order. */
export const putCalls = (network: Network) =>
  network.calls.filter(
    (call) => call.method === 'PUT' && /\/invoices\/[^/]+$/.test(new URL(call.url).pathname),
  );

export const contentOfCall = (call: RecordedCall): InvoiceDraftContent =>
  (call.body as { content: InvoiceDraftContent }).content;
