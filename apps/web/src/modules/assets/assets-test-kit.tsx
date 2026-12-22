// Helpers for the page tests of the assets module: a scripted server, a router with the module's
// routes and invented assets. Not imported by app code.
import type {
  Asset,
  AssetPrefill,
  AssetRegister,
  Category,
  Receipt,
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
import type { ReactNode } from 'react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { Toaster, TooltipProvider } from '../../ui/index.ts';
import { AssetPage } from './AssetPage.tsx';
import { AssetsPage } from './AssetsPage.tsx';
import { NewAssetPage } from './NewAssetPage.tsx';
import { ReceiptAssetsCard } from './ReceiptAssetsCard.tsx';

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
  asset: '01939c4e-0000-7000-8000-000000000a01',
  receipt: '01939c4e-0000-7000-8000-000000000b01',
  item: '01939c4e-0000-7000-8000-000000000b02',
  smallItem: '01939c4e-0000-7000-8000-000000000b03',
  hardware: '01939c4e-0000-7000-8000-000000000c01',
  file: '01939c4e-0000-7000-8000-000000000f01',
  saleInvoice: '01939c4e-0000-7000-8000-000000000d01',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';

export const categories: Category[] = [
  {
    id: ID.hardware,
    key: 'depreciation_movable',
    name: 'Abschreibung Hardware, Möbel',
    description: null,
    direction: 'expense',
    group: 'office',
    euerPosition: 'euer.ba.afa_beweglich',
    euerPositionMemo: null,
    placement: null,
    allowsDirect: false,
    isRecurringDefault: false,
    defaultPrivateSharePct: 0,
    requiredDetails: [],
    isSystem: true,
    isFavorite: false,
    archivedAt: null,
  },
];

export function asset(overrides: Partial<Asset> = {}): Asset {
  return {
    id: ID.asset,
    receiptId: ID.receipt,
    receiptItemId: ID.item,
    name: 'Notebook 14 Zoll',
    acquiredOn: '2026-07-14',
    costCents: 1500_00,
    inputTaxCents: 239_50,
    privateSharePct: 0,
    privateCents: 0,
    basisCents: 1500_00,
    method: 'linear',
    usefulLifeMonths: 36,
    categoryId: ID.hardware,
    categoryName: 'Abschreibung Hardware, Möbel',
    note: null,
    disposal: null,
    bookedCents: 250_00,
    bookValueCents: 1250_00,
    pendingCents: 0,
    removable: false,
    editable: true,
    schedule: [
      {
        taxYear: 2026,
        months: 6,
        plannedCents: 250_00,
        bookedCents: 250_00,
        pendingCents: 0,
        locked: false,
        bookValueEndCents: 1250_00,
      },
      {
        taxYear: 2027,
        months: 12,
        plannedCents: 500_00,
        bookedCents: 0,
        pendingCents: 500_00,
        locked: false,
        bookValueEndCents: 750_00,
      },
    ],
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

export function register(overrides: Partial<AssetRegister> = {}): AssetRegister {
  return {
    taxYear: 2027,
    locked: false,
    rows: [
      {
        assetId: ID.asset,
        name: 'Notebook 14 Zoll',
        acquiredOn: '2026-07-14',
        categoryId: ID.hardware,
        categoryName: 'Abschreibung Hardware, Möbel',
        method: 'linear',
        usefulLifeMonths: 36,
        costCents: 1500_00,
        basisCents: 1500_00,
        bookValueStartCents: 1250_00,
        additionCents: 0,
        depreciationCents: 500_00,
        bookedCents: 0,
        disposedOn: null,
        disposalBookValueCents: 0,
        proceedsCents: null,
        bookValueEndCents: 750_00,
      },
    ],
    totals: {
      bookValueStartCents: 1250_00,
      additionCents: 0,
      depreciationCents: 500_00,
      disposalBookValueCents: 0,
      bookValueEndCents: 750_00,
    },
    pending: { assetCount: 1, amountCents: 500_00 },
    ...overrides,
  };
}

export function prefill(overrides: Partial<AssetPrefill> = {}): AssetPrefill {
  return {
    receiptId: ID.receipt,
    receiptItemId: ID.item,
    name: 'Notebook 14 Zoll',
    acquiredOn: '2026-07-14',
    costCents: 1500_00,
    inputTaxCents: 239_50,
    privateSharePct: 0,
    privateCents: 0,
    classification: { netCents: 1260_50, netBasis: 'stated', class: 'asset' },
    suggestedMethod: 'linear',
    suggestedCategoryId: ID.hardware,
    assetId: null,
    ...overrides,
  };
}

/** A finalized expense receipt with a notebook (1.500 €) and a small item (40 €). */
export function receipt(overrides: Partial<Receipt> = {}): Receipt {
  const item = {
    categoryId: ID.hardware,
    categoryName: 'Abschreibung Hardware, Möbel',
    privateSharePct: 0,
    privateCents: 0,
    details: {},
  };
  const value: Receipt = {
    id: ID.receipt,
    status: 'open',
    isOverdue: false,
    revision: 2,
    source: 'manual',
    direction: 'expense',
    number: 'R-204',
    receiptDate: '2026-07-14',
    contactId: null,
    counterpartyName: 'Technikhaus Nord GmbH',
    serviceDate: null,
    servicePeriodStart: null,
    servicePeriodEnd: null,
    dueDate: null,
    isRecurring: false,
    items: [
      {
        ...item,
        id: ID.item,
        position: 1,
        amountCents: 1500_00,
        description: 'Notebook 14 Zoll',
        statedTax: { rateBp: 1900, cents: 239_50 },
      },
      {
        ...item,
        id: ID.smallItem,
        position: 2,
        amountCents: 40_00,
        description: 'Maus',
        statedTax: null,
      },
    ],
    grossCents: 1540_00,
    openCents: 1540_00,
    currency: 'EUR',
    original: null,
    reverseCharge: 'none',
    reverseChargeResult: null,
    paymentMethod: 'bank',
    paidOn: null,
    selfMade: null,
    sourceTransactionId: null,
    replacesReceiptId: null,
    tags: [],
    notes: null,
    file: null,
    finalizedAt: NOW,
    cancelledAt: null,
    cancelReason: null,
    createdAt: NOW,
    updatedAt: NOW,
  };
  return { ...value, ...overrides };
}

/** An invented invoice an asset may have been sold with. */
export const saleInvoices = [
  {
    id: ID.saleInvoice,
    kind: 'invoice',
    status: 'paid',
    isOverdue: false,
    number: 'RE-2027-0007',
    contactId: null,
    recipientName: 'Tischlerei Holzwerk GmbH',
    subject: 'Gebrauchtes Notebook',
    invoiceDate: '2027-02-27',
    dueDate: '2027-03-13',
    grossCents: 400_00,
    openCents: 0,
    finalizedAt: '2027-02-27T09:00:00.000Z',
    firstSentAt: null,
    updatedAt: '2027-02-27T09:00:00.000Z',
  },
];

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly register?: (call: RecordedCall) => Response;
  readonly asset?: (call: RecordedCall) => Response;
  readonly prefill?: (call: RecordedCall) => Response;
  readonly receiptAssets?: Asset[];
  readonly write?: (call: RecordedCall, path: string) => Response | undefined;
};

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
    if (path === '/api/v1/categories') return json({ taxYear: 2027, items: categories });
    if (call.method !== 'GET') {
      const answer = options.write?.(call, path);
      if (answer) return answer;
    }
    if (path === '/api/v1/assets/register') {
      return options.register?.(call) ?? json(register());
    }
    if (path === '/api/v1/assets/prefill') return options.prefill?.(call) ?? json(prefill());
    if (path === '/api/v1/assets' && call.method === 'GET') {
      return json({ items: (options.receiptAssets ?? []).map(({ schedule: _, ...rest }) => rest) });
    }
    if (path === '/api/v1/invoices' && call.method === 'GET') {
      return json({ items: saleInvoices });
    }
    if (path === `/api/v1/assets/${ID.asset}` && call.method === 'GET') {
      return options.asset?.(call) ?? json(asset());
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

function ReceiptStub() {
  return (
    <>
      <h1>Beleg</h1>
      <ReceiptAssetsCard receipt={receipt()} />
    </>
  );
}

export async function renderAssets(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/assets', AssetsPage),
      page('/assets/new', NewAssetPage),
      page('/assets/$assetId', AssetPage),
      page('/receipts', () => <h1>Belege</h1>),
      page('/receipts/$receiptId', ReceiptStub),
    ]),
    history: createMemoryHistory({ initialEntries: [initialPath] }),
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
  await screen.findAllByRole('heading');
  return { network, router };
}
