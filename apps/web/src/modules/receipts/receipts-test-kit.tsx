// Helpers for the page tests of the receipts module: a scripted server (session, receipts, files,
// categories, contacts, check, finalize, cancel), a router with the module's routes and invented
// receipts. The answers follow the contract and the API integration tests of the module.
// Not imported by app code.
import type {
  Category,
  Receipt,
  ReceiptCheck,
  ReceiptDraftContent,
  ReceiptListItem,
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
import { configure, render, screen } from '@testing-library/react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { TooltipProvider } from '../../ui/index.ts';
import { NewReceiptPage } from './NewReceiptPage.tsx';
import { ReceiptPage } from './ReceiptPage.tsx';
import { ReceiptsPage } from './ReceiptsPage.tsx';

// The page tests wait for real round trips of a scripted server; a busy machine (all packages
// testing at once) needs more than the default second.
configure({ asyncUtilTimeout: 5000 });

export type RecordedCall = {
  url: string;
  method: string;
  body: unknown;
  headers: Headers;
  /** The file names of a multipart body. */
  files: readonly string[];
};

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
  cancelled: '01939c4e-0000-7000-8000-000000000a03',
  other: '01939c4e-0000-7000-8000-000000000a04',
  created: '01939c4e-0000-7000-8000-0000000000ff',
  reentered: '01939c4e-0000-7000-8000-0000000000fe',
  office: '01939c4e-0000-7000-8000-000000000b01',
  meals: '01939c4e-0000-7000-8000-000000000b02',
  phone: '01939c4e-0000-7000-8000-000000000b03',
  consulting: '01939c4e-0000-7000-8000-000000000b04',
  papierhaus: '01939c4e-0000-7000-8000-000000000001',
  cloudhost: '01939c4e-0000-7000-8000-000000000002',
} as const;

const NOW = '2027-06-14T09:30:00.000Z';

const category = (
  id: string,
  name: string,
  patch: Partial<Category> & Pick<Category, 'direction' | 'group'>,
): Category => ({
  id,
  key: null,
  name,
  description: null,
  euerPosition: patch.direction === 'income' ? 'euer.income.services' : 'euer.expense.office',
  euerPositionMemo: null,
  placement: null,
  allowsDirect: false,
  isRecurringDefault: false,
  defaultPrivateSharePct: 0,
  requiredDetails: [],
  isSystem: false,
  isFavorite: false,
  archivedAt: null,
  ...patch,
});

export const categories: readonly Category[] = [
  category(ID.office, 'Bürobedarf', { direction: 'expense', group: 'office' }),
  category(ID.meals, 'Bewirtung', {
    direction: 'expense',
    group: 'office',
    requiredDetails: ['occasion', 'participants', 'place'],
  }),
  category(ID.phone, 'Telefon & Internet', {
    direction: 'expense',
    group: 'office',
    defaultPrivateSharePct: 30,
    isRecurringDefault: true,
  }),
  category(ID.consulting, 'Beratung', { direction: 'income', group: 'income' }),
];

const file = {
  id: '01939c4e-0000-7000-8000-000000000d01',
  name: 'papierhaus-nord.pdf',
  mime: 'application/pdf',
  sizeBytes: 84_000,
  sha256: 'a'.repeat(64),
  createdAt: NOW,
};

const base = {
  isOverdue: false,
  source: 'upload',
  direction: 'expense',
  currency: 'EUR',
  original: null,
  reverseCharge: 'none',
  reverseChargeResult: null,
  paymentMethod: 'bank',
  paidOn: null,
  selfMade: null,
  sourceTransactionId: null,
  replacesReceiptId: null,
  tags: [] as string[],
  notes: null,
  finalizedAt: null,
  cancelledAt: null,
  cancelReason: null,
  createdAt: NOW,
  updatedAt: NOW,
} as const;

const item = (patch: Partial<Receipt['items'][number]> = {}): Receipt['items'][number] => ({
  id: '01939c4e-0000-7000-8000-000000000c01',
  position: 1,
  categoryId: ID.office,
  categoryName: 'Bürobedarf',
  amountCents: 4990,
  description: 'Druckerpapier',
  privateSharePct: 0,
  privateCents: 0,
  details: {},
  statedTax: null,
  ...patch,
});

/** A draft with a file and one position – what the upload of a scan gives after editing. */
export const draftReceipt: Receipt = {
  ...base,
  id: ID.draft,
  status: 'draft',
  revision: 1,
  number: 'PN-4711',
  receiptDate: '2027-06-10',
  contactId: ID.papierhaus,
  counterpartyName: 'Papierhaus Nord',
  serviceDate: '2027-06-10',
  servicePeriodStart: null,
  servicePeriodEnd: null,
  dueDate: null,
  isRecurring: false,
  items: [item()],
  grossCents: 4990,
  openCents: 0,
  file,
};

/** A fresh upload: nothing read yet. */
export const emptyDraft: Receipt = {
  ...draftReceipt,
  id: ID.created,
  number: null,
  receiptDate: null,
  contactId: null,
  counterpartyName: null,
  serviceDate: null,
  items: [],
  grossCents: 0,
};

export const openReceipt: Receipt = {
  ...draftReceipt,
  id: ID.open,
  status: 'open',
  revision: 3,
  counterpartyName: 'Cloudhost AG',
  contactId: ID.cloudhost,
  number: 'CH-2027-118',
  openCents: 4990,
  finalizedAt: '2027-06-14T09:12:00.000Z',
};

export const cancelledReceipt: Receipt = {
  ...openReceipt,
  id: ID.cancelled,
  status: 'cancelled',
  openCents: 0,
  counterpartyName: 'Copyshop Wik',
  contactId: null,
  number: 'CW-9',
  cancelledAt: '2027-06-15T10:00:00.000Z',
  cancelReason: 'Falscher Betrag erfasst',
};

const listItemOf = (receipt: Receipt): ReceiptListItem => ({
  id: receipt.id,
  status: receipt.status,
  isOverdue: receipt.isOverdue,
  direction: receipt.direction,
  number: receipt.number,
  contactId: receipt.contactId,
  counterpartyName: receipt.counterpartyName,
  receiptDate: receipt.receiptDate,
  dueDate: receipt.dueDate,
  grossCents: receipt.grossCents,
  openCents: receipt.openCents,
  categoryName: receipt.items.length === 1 ? (receipt.items[0]?.categoryName ?? null) : null,
  itemCount: receipt.items.length,
  hasFile: receipt.file !== null,
  finalizedAt: receipt.finalizedAt,
  createdAt: receipt.createdAt,
});

export const readyCheck: ReceiptCheck = { ready: true, findings: [], duplicates: [] };

export const summaryOf = (receipts: readonly Receipt[]) => ({
  counts: {
    all: receipts.length,
    draft: receipts.filter((receipt) => receipt.status === 'draft').length,
    open: receipts.filter((receipt) => receipt.status === 'open').length,
    overdue: receipts.filter((receipt) => receipt.isOverdue).length,
    partially_paid: 0,
    paid: 0,
    cancelled: receipts.filter((receipt) => receipt.status === 'cancelled').length,
  },
  openExpenseCents: receipts.reduce((sum, receipt) => sum + receipt.openCents, 0),
  openIncomeCents: 0,
});

/** What a `PUT` stores: the content goes onto the receipt, the revision counts up. */
export function applyContent(receipt: Receipt, content: ReceiptDraftContent): Receipt {
  const items = content.items.map((entry, index) => {
    const known = categories.find((candidate) => candidate.id === entry.categoryId);
    return item({
      id: `01939c4e-0000-7000-8000-0000000001${String(index).padStart(2, '0')}`,
      position: index + 1,
      categoryId: entry.categoryId,
      categoryName: known?.name ?? null,
      amountCents: entry.amountCents,
      description: entry.description,
      privateSharePct: entry.privateSharePct,
      details: entry.details,
      statedTax: entry.statedTax,
    });
  });
  return {
    ...receipt,
    revision: receipt.revision + 1,
    direction: content.direction,
    number: content.number,
    receiptDate: content.receiptDate,
    contactId: content.contactId,
    counterpartyName: content.counterpartyName,
    serviceDate: content.serviceDate,
    servicePeriodStart: content.servicePeriodStart,
    servicePeriodEnd: content.servicePeriodEnd,
    dueDate: content.dueDate,
    isRecurring: content.isRecurring,
    paymentMethod: content.paymentMethod,
    paidOn: content.paidOn,
    tags: content.tags,
    notes: content.notes,
    selfMade: content.selfMade,
    items,
    grossCents: items.reduce((sum, entry) => sum + (entry.amountCents ?? 0), 0),
  };
}

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly receipts?: readonly Receipt[];
  readonly list?: (query: URLSearchParams) => Response;
  readonly summary?: (query: URLSearchParams) => Response;
  /** Answers `POST /receipts/upload`; default: a new empty draft with the file. */
  readonly upload?: (call: RecordedCall, index: number) => Response | Promise<Response>;
  readonly put?: (
    call: RecordedCall,
    stored: Receipt,
    content: ReceiptDraftContent,
  ) => Response | Promise<Response>;
  readonly check?: (receipt: Receipt) => Response;
  readonly finalize?: (call: RecordedCall, receipt: Receipt) => Response;
  readonly cancel?: (call: RecordedCall, receipt: Receipt) => Response;
  readonly file?: (receipt: Receipt) => Response;
  readonly other?: (call: RecordedCall, path: string) => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const stored = new Map<string, Receipt>(
    (options.receipts ?? [draftReceipt, openReceipt, cancelledReceipt]).map((receipt) => [
      receipt.id,
      receipt,
    ]),
  );
  const calls: RecordedCall[] = [];
  let uploads = 0;
  let inFlight = 0;
  const stats = { peakUploads: 0 };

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
      files:
        raw instanceof FormData
          ? [...raw.values()].flatMap((value) => (value instanceof File ? [value.name] : []))
          : [],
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
    if (path === '/api/v1/categories') {
      const direction = url.searchParams.get('direction');
      return json({
        taxYear: 2027,
        items: categories.filter(
          (entry) =>
            direction === null || entry.direction === direction || entry.direction === 'neutral',
        ),
      });
    }
    if (path === '/api/v1/contacts' && call.method === 'GET') {
      const all = [
        { id: ID.papierhaus, displayName: 'Papierhaus Nord', number: 'K-2001' },
        { id: ID.cloudhost, displayName: 'Cloudhost AG', number: 'K-2002' },
      ];
      const q = (url.searchParams.get('q') ?? '').toLowerCase();
      const items = all
        .filter((contact) => contact.displayName.toLowerCase().includes(q))
        .map((contact) => ({
          ...contact,
          kind: 'organization',
          roles: ['supplier'],
          city: 'Kiel',
          billingEmail: null,
          archived: false,
        }));
      return json({
        items,
        counts: { all: items.length, customer: 0, supplier: items.length, partner: 0, lead: 0 },
      });
    }
    if (path === '/api/v1/receipts/summary') {
      return options.summary?.(url.searchParams) ?? json(summaryOf([...stored.values()]));
    }
    if (path === '/api/v1/receipts/upload' && call.method === 'POST') {
      uploads += 1;
      inFlight += 1;
      stats.peakUploads = Math.max(stats.peakUploads, inFlight);
      const index = uploads;
      const answer = options.upload
        ? Promise.resolve(options.upload(call, index))
        : Promise.resolve(
            json(
              {
                receipt: {
                  ...emptyDraft,
                  id: `${ID.created.slice(0, -2)}${String(index).padStart(2, '0')}`,
                },
                duplicates: [],
              },
              201,
            ),
          );
      return answer.finally(() => {
        inFlight -= 1;
      });
    }
    if (path === '/api/v1/receipts' && call.method === 'GET') {
      return (
        options.list?.(url.searchParams) ?? json({ items: [...stored.values()].map(listItemOf) })
      );
    }
    if (path === '/api/v1/receipts' && call.method === 'POST') {
      stored.set(ID.created, emptyDraft);
      return json(emptyDraft, 201);
    }
    const one = /^\/api\/v1\/receipts\/([^/]+)(\/[a-z]+)?$/.exec(path);
    if (one) {
      const receipt = stored.get(one[1] ?? '');
      if (!receipt) return apiFailure(404, 'NOT_FOUND');
      const sub = one[2];
      if (sub === undefined && call.method === 'GET') return json(receipt);
      if (sub === undefined && call.method === 'PUT') {
        const body = call.body as { revision: number; content: ReceiptDraftContent };
        if (options.put) return options.put(call, receipt, body.content);
        const next = applyContent(receipt, body.content);
        stored.set(receipt.id, next);
        return json(next);
      }
      if (sub === undefined && call.method === 'DELETE') {
        stored.delete(receipt.id);
        return new Response(null, { status: 204 });
      }
      if (sub === '/check') return options.check?.(receipt) ?? json(readyCheck);
      if (sub === '/finalize') {
        if (options.finalize) return options.finalize(call, receipt);
        const final: Receipt = {
          ...receipt,
          status: 'open',
          revision: receipt.revision + 1,
          openCents: receipt.grossCents,
          finalizedAt: NOW,
        };
        stored.set(receipt.id, final);
        return json(final);
      }
      if (sub === '/cancel') {
        if (options.cancel) return options.cancel(call, receipt);
        const body = call.body as { reason: string; reenter: boolean };
        const done: Receipt = {
          ...receipt,
          status: 'cancelled',
          openCents: 0,
          cancelledAt: NOW,
          cancelReason: body.reason,
        };
        stored.set(receipt.id, done);
        const draft = body.reenter
          ? {
              ...receipt,
              id: ID.reentered,
              status: 'draft' as const,
              revision: 1,
              replacesReceiptId: receipt.id,
              finalizedAt: null,
              openCents: 0,
            }
          : null;
        if (draft) stored.set(draft.id, draft);
        return json({ receipt: done, draft });
      }
      if (sub === '/file' && call.method === 'GET') {
        if (options.file) return options.file(receipt);
        return new Response(new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), {
          headers: { 'Content-Type': 'application/pdf' },
        });
      }
      if (sub === '/file' && call.method === 'DELETE') {
        const next = { ...receipt, file: null };
        stored.set(receipt.id, next);
        return json(next);
      }
    }
    // The timeline of the detail page: nothing happened by default.
    if (path === '/api/v1/activities' && call.method === 'GET')
      return json({ items: [], total: 0 });
    return options.other?.(call, path) ?? apiFailure(500, 'INTERNAL');
  };

  return { fetch: fetchLike, calls, stored, stats };
}

export type Network = ReturnType<typeof backend>;

export async function renderReceipts(
  initialPath: string,
  network: Network = backend(),
  delay = 20,
) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    path: '/receipts',
    component: ReceiptsPage,
  });
  const fresh = createRoute({
    getParentRoute: () => root,
    path: '/receipts/new',
    component: NewReceiptPage,
  });
  const detail = createRoute({
    getParentRoute: () => root,
    path: '/receipts/$receiptId',
    component: () => <ReceiptPage autosaveDelayMs={delay} />,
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

/** The `PUT` calls of the editor, in order. */
export const putCalls = (network: Network) =>
  network.calls.filter(
    (call) => call.method === 'PUT' && /\/receipts\/[^/]+$/.test(new URL(call.url).pathname),
  );

export const contentOfCall = (call: RecordedCall): ReceiptDraftContent =>
  (call.body as { content: ReceiptDraftContent }).content;

export const uploadCalls = (network: Network) =>
  network.calls.filter((call) => call.method === 'POST' && call.url.endsWith('/receipts/upload'));
