// Helpers for the page tests of the contacts module: a scripted server (session and contacts),
// a router with the three routes and invented contacts. Not imported by app code.
import type {
  Contact,
  ContactListItem,
  ContactListQuery,
  WorkspaceRole,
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
import { ContactDetailPage } from './ContactDetailPage.tsx';
import { ContactsPage, NewContactPage } from './ContactsPage.tsx';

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
  sonnenkorn: '01939c4e-0000-7000-8000-000000000001',
  lenz: '01939c4e-0000-7000-8000-000000000002',
  petersen: '01939c4e-0000-7000-8000-000000000003',
  created: '01939c4e-0000-7000-8000-0000000000ff',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';

export const sonnenkorn: Contact = {
  id: ID.sonnenkorn,
  number: 'K-1001',
  kind: 'organization',
  roles: ['customer'],
  displayName: 'Bäckerei Sonnenkorn',
  salutation: null,
  title: null,
  firstName: null,
  lastName: null,
  nameAddition: null,
  organizationName: 'Bäckerei Sonnenkorn',
  parentOrganization: null,
  position: null,
  formOfAddress: 'formal',
  paymentTermDays: 30,
  isBusiness: true,
  vatId: null,
  notes: 'Schreibt die Rechnungsnummer mal mit, mal ohne Punkt.',
  customFields: { Steuernummer: '12/345/67890' },
  addresses: [
    {
      id: '01939c4e-0000-7000-8000-0000000000a1',
      label: null,
      street: 'Marktgasse 3',
      addressAddition: null,
      zip: '24103',
      city: 'Kiel',
      country: 'DE',
      isBilling: true,
    },
  ],
  channels: [
    {
      id: '01939c4e-0000-7000-8000-0000000000b1',
      kind: 'email',
      value: 'rechnung@sonnenkorn.billjack.example',
      label: null,
      isBillingEmail: true,
    },
    {
      id: '01939c4e-0000-7000-8000-0000000000b2',
      kind: 'phone',
      value: '0431 555 01 23',
      label: null,
      isBillingEmail: false,
    },
  ],
  bankAccounts: [
    {
      id: '01939c4e-0000-7000-8000-0000000000c1',
      iban: 'DE89370400440532013000',
      holder: 'Bäckerei Sonnenkorn',
    },
  ],
  archivedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
};

export const lenz: Contact = {
  ...sonnenkorn,
  id: ID.lenz,
  number: null,
  kind: 'person',
  roles: ['customer', 'lead'],
  displayName: 'Tobias Lenz',
  salutation: 'mr',
  firstName: 'Tobias',
  lastName: 'Lenz',
  organizationName: null,
  parentOrganization: { id: ID.sonnenkorn, displayName: 'Bäckerei Sonnenkorn' },
  position: 'Inhaber',
  notes: null,
  customFields: {},
  addresses: [],
  channels: [],
  bankAccounts: [],
  paymentTermDays: null,
};

const itemOf = (contact: Contact): ContactListItem => ({
  id: contact.id,
  number: contact.number,
  kind: contact.kind,
  roles: contact.roles,
  displayName: contact.displayName,
  city: contact.addresses[0]?.city ?? null,
  billingEmail: contact.channels.find((c) => c.kind === 'email')?.value ?? null,
  archived: contact.archivedAt !== null,
});

export const listItems = [itemOf(sonnenkorn), itemOf(lenz)];

export const countsOf = (all: number) => ({ all, customer: all, supplier: 0, partner: 0, lead: 0 });

export type Backend = {
  readonly role?: WorkspaceRole;
  /** Answers `GET /contacts`; the default returns the two contacts. */
  readonly list?: (query: URLSearchParams) => Response;
  readonly contacts?: readonly Contact[];
  /** Answers every other call to a contact route (`POST`, `PATCH`, archive …). */
  readonly write?: (call: RecordedCall, path: string) => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const contacts = options.contacts ?? [sonnenkorn, lenz];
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
    if (path === '/api/v1/contacts' && call.method === 'GET') {
      return (
        options.list?.(url.searchParams) ??
        json({ items: listItems, counts: { ...countsOf(2), lead: 1 } })
      );
    }
    const detail = /^\/api\/v1\/contacts\/([^/]+)$/.exec(path);
    if (detail && call.method === 'GET') {
      const found = contacts.find((contact) => contact.id === detail[1]);
      return found ? json(found) : apiFailure(404, 'NOT_FOUND');
    }
    // Documents and timeline of the detail page: nothing by default.
    if (call.method === 'GET' && (path === '/api/v1/invoices' || path === '/api/v1/receipts')) {
      return json({ items: [] });
    }
    if (call.method === 'GET' && path === '/api/v1/activities')
      return json({ items: [], total: 0 });
    return options.write?.(call, path) ?? apiFailure(500, 'INTERNAL');
  });
}

export async function renderContacts(
  initialPath: string,
  network: ReturnType<typeof backend> = backend(),
) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    path: '/contacts',
    component: ContactsPage,
  });
  const fresh = createRoute({
    getParentRoute: () => root,
    path: '/contacts/new',
    component: NewContactPage,
  });
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/contacts/$contactId',
    component: ContactDetailPage,
  });
  const router = createRouter({
    routeTree: root.addChildren([list, fresh, detail]),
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

/** The contacts calls of a list request, in order. */
export const listCalls = (network: ReturnType<typeof backend>) =>
  network.calls
    .filter((call) => call.method === 'GET' && new URL(call.url).pathname === '/api/v1/contacts')
    .map((call) => new URL(call.url).searchParams);

export type { ContactListQuery };
