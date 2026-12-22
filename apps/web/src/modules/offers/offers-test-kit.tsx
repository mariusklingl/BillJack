// Helpers for the page tests of the offers module: a scripted server, a router with the module's
// routes and an invented offer. Not imported by app code.
import {
  DEFAULT_LAYOUT_SETTINGS,
  type Offer,
  type OfferListItem,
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
import { OfferDetailPage } from './OfferDetailPage.tsx';
import { OfferEditorPage } from './OfferEditorPage.tsx';
import { OffersPage } from './OffersPage.tsx';

export type RecordedCall = { url: string; method: string; body: unknown };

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
  offer: '01939c4e-0000-7000-8000-000000000f01',
  draft: '01939c4e-0000-7000-8000-000000000f02',
  contact: '01939c4e-0000-7000-8000-000000000001',
  invoice: '01939c4e-0000-7000-8000-000000000b01',
  file: '01939c4e-0000-7000-8000-000000000e01',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';

const ISSUER = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: null,
  addressLines: ['Musterweg 12', '24103 Kiel'],
  country: 'DE',
  phone: null,
  email: 'hallo@billjack.example',
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  bank: null,
  logoFileId: null,
  smallBusinessNotice: 'Gemäß § 19 UStG wird keine Umsatzsteuer berechnet.',
};

/** An open offer AN-1001 over 1.020,00 €, valid until 04.04.2027. */
export function sampleOffer(overrides: Partial<Offer> = {}): Offer {
  return {
    id: ID.offer,
    status: 'open',
    isExpired: false,
    number: 'AN-1001',
    revision: 2,
    version: 1,
    previousOfferId: null,
    supersededById: null,
    contactId: ID.contact,
    recipient: {
      name: 'Tischlerei Holzwerk GmbH',
      contactPerson: null,
      addressLines: ['Werftstraße 8', '24143 Kiel'],
      country: 'DE',
      vatId: null,
      number: null,
    },
    issuer: {
      ...ISSUER,
      taxStatus: {
        periodId: '01939c4e-0000-7000-8000-000000000e09',
        regime: 'small_business',
        incomeType: 'freelance',
      },
    },
    placeOfSupply: 'DE',
    offerDate: '2027-03-05',
    validUntil: '2027-04-04',
    reference: null,
    subject: 'Relaunch der Website',
    headerText: '{{contact.greeting}},\n\nfolgende Leistungen biete ich an:',
    footerText: 'Viele Grüße',
    headerTextResolved: 'Sehr geehrte Damen und Herren,\n\nfolgende Leistungen biete ich an:',
    footerTextResolved: 'Viele Grüße',
    items: [
      {
        id: '01939c4e-0000-7000-8000-000000000f11',
        position: 1,
        productId: null,
        name: 'Relaunch der Website',
        description: null,
        quantityMilli: 12_000,
        unit: 'Std.',
        unitPriceCents: 8500,
        discount: null,
        discountCents: 0,
        taxCode: 'KU19',
        taxRateBp: 0,
        netCents: 102_000,
        taxCents: 0,
        grossCents: 102_000,
      },
    ],
    subtotalCents: 102_000,
    totalDiscount: null,
    totalDiscountCents: 0,
    netCents: 102_000,
    taxCents: 0,
    grossCents: 102_000,
    currency: 'EUR',
    taxMode: 'small_business',
    finalizedAt: NOW,
    pdf: {
      id: ID.file,
      name: 'Angebot AN-1001.pdf',
      mime: 'application/pdf',
      sizeBytes: 24_000,
      sha256: 'a'.repeat(64),
      createdAt: NOW,
    },
    sentAt: null,
    decidedAt: null,
    invoiceId: null,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

/** The same offer as a draft. */
export const sampleDraft = (overrides: Partial<Offer> = {}): Offer =>
  sampleOffer({
    id: ID.draft,
    status: 'draft',
    number: null,
    issuer: null,
    finalizedAt: null,
    pdf: null,
    headerTextResolved: null,
    footerTextResolved: null,
    taxMode: null,
    ...overrides,
  });

export const listItemOf = (offer: Offer): OfferListItem => ({
  id: offer.id,
  status: offer.status,
  isExpired: offer.isExpired,
  number: offer.number,
  version: offer.version,
  contactId: offer.contactId,
  recipientName: offer.recipient?.name ?? null,
  subject: offer.subject,
  offerDate: offer.offerDate,
  validUntil: offer.validUntil,
  grossCents: offer.grossCents,
  sentAt: offer.sentAt,
  invoiceId: offer.invoiceId,
  updatedAt: offer.updatedAt,
});

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly offers?: readonly Offer[];
  /** Answer of `GET /offers/:id/check`. */
  readonly check?: () => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const stored = new Map((options.offers ?? [sampleOffer()]).map((o) => [o.id, o]));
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
        issuer: ISSUER,
        layout: { ...DEFAULT_LAYOUT_SETTINGS },
        taxMode: 'small_business',
        companyMissing: [],
        numberPreview: 'RE-2051',
        defaultPaymentTermDays: 14,
      });
    }
    if (path === '/api/v1/invoices/contact-defaults') {
      return json({
        recipient: sampleOffer().recipient,
        paymentTermDays: 14,
        placeOfSupply: 'DE',
        greeting: 'Sehr geehrte Damen und Herren',
        email: 'buchhaltung@holzwerk.example',
      });
    }
    if (path === '/api/v1/settings/units') {
      return json({ items: [{ id: '01939c4e-0000-7000-8000-000000000e02', label: 'Std.' }] });
    }
    if (path === '/api/v1/contacts') {
      return json({ items: [], counts: { all: 0, customer: 0, supplier: 0, partner: 0, lead: 0 } });
    }
    if (path === `/api/v1/contacts/${ID.contact}`) {
      return json({ id: ID.contact, displayName: 'Tischlerei Holzwerk GmbH' });
    }
    if (path === '/api/v1/delivery/messages' && call.method === 'GET') return json({ items: [] });
    if (path === '/api/v1/offers' && call.method === 'GET') {
      return json({ items: [...stored.values()].map(listItemOf) });
    }
    if (path === '/api/v1/offers/summary') {
      return json({
        counts: {
          all: stored.size,
          draft: 0,
          open: stored.size,
          expired: 0,
          accepted: 0,
          rejected: 0,
          superseded: 0,
        },
      });
    }
    const one = /^\/api\/v1\/offers\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (one) {
      const found = stored.get(one[1] ?? '');
      if (!found) return apiFailure(404, 'NOT_FOUND');
      const action = one[2];
      if (action === undefined && call.method === 'GET') return json(found);
      if (action === undefined && call.method === 'PUT') {
        const saved = { ...found, revision: found.revision + 1 };
        stored.set(found.id, saved);
        return json(saved);
      }
      if (action === '/check') {
        return options.check?.() ?? json({ ready: true, findings: [], numberPreview: 'AN-1002' });
      }
      if (action === '/finalize') {
        const final = sampleOffer({ id: found.id, number: 'AN-1002' });
        stored.set(found.id, final);
        return json(final);
      }
      if (action === '/accept') {
        const accepted = { ...found, status: 'accepted' as const, decidedAt: NOW };
        stored.set(found.id, accepted);
        return json(accepted);
      }
      if (action === '/reject') return json({ ...found, status: 'rejected', decidedAt: NOW });
      if (action === '/revise') return json(sampleDraft({ version: 2 }), 201);
      if (action === '/convert') {
        return json(
          { offer: { ...found, invoiceId: ID.invoice }, invoiceId: ID.invoice, created: true },
          201,
        );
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

export async function renderOffers(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/offers', OffersPage),
      page('/offers/$offerId', OfferDetailPage),
      page('/offers/$offerId/edit', OfferEditorPage),
      page('/invoices/$invoiceId/edit', () => <h1>Rechnungsentwurf</h1>),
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
