// Helpers for the page tests of the corrections module: a scripted server, a router with the
// module's routes and an invented invoice with its corrections. Not imported by app code.
import {
  DEFAULT_LAYOUT_SETTINGS,
  type CorrectionCheck,
  type CorrectionListItem,
  type CorrectionSource,
  type Invoice,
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
import { CorrectionDetailPage } from './CorrectionDetailPage.tsx';
import { CorrectionsPage } from './CorrectionsPage.tsx';

export type RecordedCall = { url: string; method: string; body: unknown; headers: Headers };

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
  invoice: '01939c4e-0000-7000-8000-000000000c01',
  storno: '01939c4e-0000-7000-8000-000000000c02',
  draft: '01939c4e-0000-7000-8000-000000000c03',
  contact: '01939c4e-0000-7000-8000-000000000001',
} as const;

const NOW = '2027-06-14T09:30:00.000Z';

const recipient: NonNullable<Invoice['recipient']> = {
  name: 'Tischlerei Holzwerk GmbH',
  contactPerson: null,
  addressLines: ['Werftstraße 8', '24143 Kiel'],
  country: 'DE',
  vatId: null,
  number: '1001',
};

const issuer = {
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
  taxStatus: {
    periodId: '01939c4e-0000-7000-8000-000000000f01',
    regime: 'small_business',
    incomeType: 'freelance',
  },
  smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
} satisfies NonNullable<Invoice['issuer']>;

const line = (overrides: Partial<Invoice['items'][number]>): Invoice['items'][number] => ({
  id: '01939c4e-0000-7000-8000-000000000e01',
  position: 1,
  productId: null,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 3000,
  unit: 'Std.',
  unitPriceCents: 8500,
  discount: null,
  discountCents: 0,
  taxCode: 'KU19',
  taxRateBp: 0,
  netCents: 25500,
  taxCents: 0,
  grossCents: 25500,
  ...overrides,
});

/** The finalized cancellation of invoice RE-2044 (255,00 €, paid): 255,00 € owed back. */
export const storno: Invoice = {
  id: ID.storno,
  kind: 'correction',
  status: 'open',
  isOverdue: false,
  number: 'RK-1001',
  revision: 1,
  contactId: ID.contact,
  recipient,
  placeOfSupply: 'DE',
  taxableDomestic: true,
  invoiceDate: '2027-06-14',
  serviceDate: '2027-06-01',
  servicePeriodStart: null,
  servicePeriodEnd: null,
  paymentTermDays: null,
  dueDate: null,
  reference: null,
  subject: 'Storno zu Website-Pflege Juni',
  headerText: null,
  footerText: null,
  headerTextResolved: 'Hiermit stornieren wir die Rechnung RE-2044.',
  footerTextResolved: 'Mit freundlichen Grüßen',
  items: [line({ quantityMilli: -3000, netCents: -25500, grossCents: -25500 })],
  subtotalCents: -25500,
  totalDiscount: null,
  totalDiscountCents: 0,
  netCents: -25500,
  taxCents: 0,
  grossCents: -25500,
  openCents: -25500,
  currency: 'EUR',
  taxMode: 'small_business',
  issuer,
  correction: {
    invoiceId: ID.invoice,
    invoiceNumber: 'RE-2044',
    invoiceDate: '2027-06-01',
    kind: 'cancellation',
    reason: 'Rechnung doppelt gestellt',
  },
  recurringTemplateId: null,
  recurringPeriodStart: null,
  paymentCode: false,
  finalizedAt: '2027-06-14T09:12:00.000Z',
  pdf: {
    id: '01939c4e-0000-7000-8000-000000000d01',
    name: 'RK-1001 Stornorechnung.pdf',
    mime: 'application/pdf',
    sizeBytes: 64_000,
    sha256: 'b'.repeat(64),
    createdAt: NOW,
  },
  firstSentAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

/** A partial correction draft of invoice RE-2050 (3 h × 85,00 € + domain 12,00 €, open). */
export const draft: Invoice = {
  ...storno,
  id: ID.draft,
  status: 'draft',
  number: null,
  revision: 2,
  subject: 'Korrektur zu Website-Pflege Juni',
  headerTextResolved: null,
  footerTextResolved: null,
  items: [
    line({ quantityMilli: -3000, netCents: -25500, grossCents: -25500 }),
    line({
      position: 2,
      name: 'Domain',
      quantityMilli: -1000,
      unit: 'Jahr',
      unitPriceCents: 1200,
      netCents: -1200,
      grossCents: -1200,
    }),
  ],
  subtotalCents: -26700,
  netCents: -26700,
  grossCents: -26700,
  openCents: 0,
  issuer: null,
  correction: {
    invoiceId: ID.invoice,
    invoiceNumber: 'RE-2050',
    invoiceDate: '2027-06-01',
    kind: 'partial',
    reason: null,
  },
  finalizedAt: null,
  pdf: null,
};

const sourceItem = (overrides: Partial<CorrectionSource['items'][number]>) => ({
  position: 1,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 3000,
  unit: 'Std.',
  unitPriceCents: 8500,
  discount: null,
  amountCents: 25500,
  netCents: 25500,
  creditedAmountCents: 0,
  creditedDiscountCents: 0,
  correctable: true,
  ...overrides,
});

/** Invoice RE-2050 as the editor reads it: 267,00 €, nothing paid, nothing corrected yet. */
export const source: CorrectionSource = {
  invoiceId: ID.invoice,
  number: 'RE-2050',
  invoiceDate: '2027-06-01',
  status: 'open',
  recipientName: recipient.name,
  grossCents: 26700,
  openCents: 26700,
  subtotalCents: 26700,
  totalDiscount: null,
  totalDiscountCents: 0,
  items: [
    sourceItem({}),
    sourceItem({
      position: 2,
      name: 'Domain',
      quantityMilli: 1000,
      unit: 'Jahr',
      unitPriceCents: 1200,
      amountCents: 1200,
      netCents: 1200,
    }),
  ],
  creditedSubtotalCents: 0,
  creditedTotalDiscountCents: 0,
  creditedCents: 0,
  correctableCents: 26700,
  cancelBlocker: null,
  numberPreview: 'RK-1002',
};

export const readyCheck: CorrectionCheck = {
  ready: true,
  findings: [],
  numberPreview: 'RK-1002',
  effect: null,
};

export const listItemOf = (invoice: Invoice): CorrectionListItem => ({
  id: invoice.id,
  correctionKind: invoice.correction?.kind ?? 'partial',
  status: invoice.status,
  number: invoice.number,
  invoiceId: invoice.correction?.invoiceId ?? ID.invoice,
  invoiceNumber: invoice.correction?.invoiceNumber ?? '',
  contactId: invoice.contactId,
  recipientName: invoice.recipient?.name ?? null,
  subject: invoice.subject,
  invoiceDate: invoice.invoiceDate,
  grossCents: invoice.grossCents,
  refundDueCents: -invoice.openCents,
  finalizedAt: invoice.finalizedAt,
  updatedAt: invoice.updatedAt,
});

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly corrections?: readonly Invoice[];
  readonly source?: CorrectionSource;
  readonly check?: () => Response;
  readonly finalize?: (call: RecordedCall) => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const stored = new Map((options.corrections ?? [storno, draft]).map((c) => [c.id, c]));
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
      const { taxStatus: _taxStatus, ...sender } = issuer;
      return json({
        issuer: sender,
        layout: { ...DEFAULT_LAYOUT_SETTINGS },
        taxMode: 'small_business',
        companyMissing: [],
        numberPreview: 'RE-2051',
        defaultPaymentTermDays: 14,
      });
    }
    if (path === '/api/v1/corrections' && call.method === 'GET') {
      return json({ items: [...stored.values()].map(listItemOf) });
    }
    if (path === '/api/v1/corrections/source') {
      return json(options.source ?? source);
    }
    const one = /^\/api\/v1\/corrections\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (one) {
      const found = stored.get(one[1] ?? '');
      if (!found) return apiFailure(404, 'NOT_FOUND');
      if (one[2] === undefined && call.method === 'GET') return json(found);
      if (one[2] === undefined && call.method === 'PUT') {
        const next = { ...found, revision: found.revision + 1 };
        stored.set(found.id, next);
        return json(next);
      }
      if (one[2] === undefined && call.method === 'DELETE') {
        stored.delete(found.id);
        return new Response(null, { status: 204 });
      }
      if (one[2] === '/check') return options.check?.() ?? json(readyCheck);
      if (one[2] === '/finalize') {
        if (options.finalize) return options.finalize(call);
        const final = { ...storno, id: found.id, number: 'RK-1002', status: 'paid' as const };
        stored.set(found.id, final);
        return json(final);
      }
    }
    // The timeline of the detail page: nothing happened by default.
    if (path === '/api/v1/activities' && call.method === 'GET')
      return json({ items: [], total: 0 });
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
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    return Promise.resolve(reply(call, url));
  };

  return { fetch: fetchLike, calls, stored };
}

export type Network = ReturnType<typeof backend>;

export async function renderCorrections(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    path: '/corrections',
    component: CorrectionsPage,
  });
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/corrections/$correctionId',
    component: CorrectionDetailPage,
  });
  const invoice = createRoute({
    getParentRoute: () => root,
    path: '/invoices/$invoiceId',
    component: () => <h1>Rechnung</h1>,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, detail, invoice]),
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
