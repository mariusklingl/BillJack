// Helpers for the page tests of the banking module: a scripted server (session, accounts,
// movements, imports), a router with the pages and invented data. Not imported by app code.
import type {
  AccountCoverage,
  BankImport,
  BankImportMapping,
  CoverageConfirmation,
  CoverageResponse,
  ImportPreview,
  PaymentAccount,
  Transaction,
  TransactionDetail,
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
import { BankPage, RecordTransactionPage } from './BankPage.tsx';
import { ImportHistoryPage } from './ImportHistoryPage.tsx';
import { ImportPage } from './ImportPage.tsx';

export type RecordedCall = {
  url: string;
  method: string;
  body: unknown;
  headers: Headers;
  /** The multipart body of an upload. */
  form: FormData | undefined;
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function apiFailure(
  status: number,
  code: string,
  details?: Record<string, unknown>,
): Response {
  return json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );
}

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
      form: raw instanceof FormData ? raw : undefined,
    };
    calls.push(call);
    return Promise.resolve(reply(call));
  };
  return { fetch: fetchLike, calls };
}

export const ID = {
  business: '01939c4e-0000-7000-8000-000000000a01',
  cash: '01939c4e-0000-7000-8000-000000000a02',
  private: '01939c4e-0000-7000-8000-000000000a03',
  rent: '01939c4e-0000-7000-8000-000000000b01',
  coffee: '01939c4e-0000-7000-8000-000000000b02',
  import: '01939c4e-0000-7000-8000-000000000c01',
  file: '01939c4e-0000-7000-8000-000000000d01',
  camt: '01939c4e-0000-7000-8000-000000000a04',
  custom: '01939c4e-0000-7000-8000-000000000a05',
  mapping: '01939c4e-0000-7000-8000-000000000e01',
} as const;

const NOW = '2027-03-05T09:30:00.000Z';
export const EXAMPLE_IBAN = 'DE89370400440532013000';

const account = (patch: Partial<PaymentAccount>): PaymentAccount => ({
  id: ID.business,
  name: 'Geschäftskonto',
  kind: 'bank',
  systemKey: null,
  currency: 'EUR',
  iban: EXAMPLE_IBAN,
  importProfile: 'n26_csv',
  openingBalanceCents: 100_000,
  openingDate: '2027-01-01',
  bankBalanceCents: null,
  bankBalanceDate: null,
  archivedAt: null,
  balanceCents: 123_456,
  bankBalanceDifferenceCents: null,
  transactionCount: 2,
  openCount: 2,
  lastImportAt: '2027-03-04T08:00:00.000Z',
  createdAt: NOW,
  updatedAt: NOW,
  ...patch,
});

export const business = account({});
export const cash = account({
  id: ID.cash,
  name: 'Barkasse',
  kind: 'cash',
  systemKey: 'cash',
  iban: null,
  importProfile: null,
  openingBalanceCents: 0,
  openingDate: null,
  balanceCents: 5_000,
  transactionCount: 1,
  openCount: 1,
  lastImportAt: null,
});
export const privateAccount = account({
  id: ID.private,
  name: 'Privat bezahlt',
  kind: 'private',
  systemKey: 'private',
  iban: null,
  importProfile: null,
  openingBalanceCents: 0,
  openingDate: null,
  balanceCents: 0,
  transactionCount: 0,
  openCount: 0,
  lastImportAt: null,
});

export const rent: Transaction = {
  id: ID.rent,
  accountId: ID.business,
  importId: ID.import,
  bookingDate: '2027-03-01',
  valueDate: '2027-03-01',
  counterpartyName: 'Muster Vermietung',
  counterpartyIban: 'DE44990123453000000005',
  type: 'transfer',
  reference: 'Miete März',
  amountCents: -85_000,
  original: null,
  openCents: 85_000,
  state: 'open',
  note: null,
  createdAt: NOW,
};

export const coffee: Transaction = {
  ...rent,
  id: ID.coffee,
  bookingDate: '2027-03-02',
  counterpartyName: 'Kaffeerösterei Nordlicht',
  counterpartyIban: null,
  type: 'card',
  reference: null,
  amountCents: -1_190,
  original: { amountCents: 1_290, currency: 'USD', exchangeRate: '1.0840000000' },
  openCents: 0,
  state: 'allocated',
};

export const rentDetail: TransactionDetail = {
  ...rent,
  raw: {
    'Booking Date': '2027-03-01',
    'Partner Name': '=HYPERLINK("https://billjack.example","klick")',
    'Payment Reference': 'Miete März',
  },
  import: { id: ID.import, fileName: 'umsaetze-maerz.csv', importedAt: NOW },
};

export const bankImport: BankImport = {
  id: ID.import,
  accountId: ID.business,
  profile: 'n26_csv',
  file: {
    id: ID.file,
    name: 'umsaetze-maerz.csv',
    mime: 'text/csv',
    sizeBytes: 1200,
    sha256: 'a'.repeat(64),
    createdAt: NOW,
  },
  rowsTotal: 3,
  rowsNew: 2,
  rowsDuplicate: 1,
  rowsInvalid: 0,
  period: { from: '2027-03-01', to: '2027-03-02' },
  inCents: 0,
  outCents: -86_190,
  balanceBeforeCents: 209_646,
  balanceAfterCents: 123_456,
  importedAt: NOW,
  importedByName: 'Jana Petersen',
};

export const preview: ImportPreview = {
  sha256: 'b'.repeat(64),
  fileName: 'umsaetze-maerz.csv',
  profile: 'n26_csv',
  rowsTotal: 4,
  rowsNew: 2,
  rowsDuplicate: 1,
  rowsInvalid: 1,
  period: { from: '2027-03-01', to: '2027-03-02' },
  inCents: 0,
  outCents: -86_190,
  balanceBeforeCents: 209_646,
  balanceAfterCents: 123_456,
  newRows: [
    {
      line: 3,
      bookingDate: '2027-03-02',
      counterpartyName: 'Kaffeerösterei Nordlicht',
      reference: null,
      type: 'card',
      amountCents: -1_190,
      original: null,
    },
    {
      line: 2,
      bookingDate: '2027-03-01',
      counterpartyName: 'Muster Vermietung',
      reference: 'Miete März',
      type: 'transfer',
      amountCents: -85_000,
      original: null,
    },
  ],
  invalidRows: [
    { line: 5, problem: 'amount_invalid', value: '12,5x', raw: '2027-03-02,Foo,12,5x' },
  ],
  backfill: { count: 2, from: '2027-03-01', to: '2027-03-02' },
  importedBefore: null,
  statement: null,
  possiblyExisting: null,
};

/** An account read by camt.053. */
export const camtAccount = account({
  id: ID.camt,
  name: 'Sparkonto Beispielbank',
  iban: 'DE48990123451000000001',
  importProfile: 'camt053',
});

/** The preview of a camt.053 statement after a change from N26-CSV; numbers as the API sends them. */
export const camtPreview: ImportPreview = {
  sha256: 'c'.repeat(64),
  fileName: 'auszug-maerz.xml',
  profile: 'camt053',
  rowsTotal: 4,
  rowsNew: 1,
  rowsDuplicate: 3,
  rowsInvalid: 0,
  period: { from: '2027-03-01', to: '2027-03-31' },
  inCents: 0,
  outCents: -3_000,
  balanceBeforeCents: 50_000,
  balanceAfterCents: 47_000,
  newRows: [
    {
      line: 4,
      bookingDate: '2027-03-12',
      counterpartyName: 'Muster Hosting GmbH',
      reference: 'Posten 2027-03-12',
      type: 'transfer',
      amountCents: -3_000,
      original: null,
    },
  ],
  invalidRows: [],
  backfill: null,
  importedBefore: null,
  statement: {
    closingBalance: { amountCents: 46_700, date: '2027-03-31' },
    updatesBankBalance: true,
    pendingSkipped: 2,
    balancesAddUp: false,
  },
  possiblyExisting: {
    count: 2,
    through: '2027-03-10',
    rows: [
      {
        line: 1,
        bookingDate: '2027-03-01',
        counterpartyName: 'Muster Hosting GmbH',
        reference: 'Posten 2027-03-01',
        type: 'transfer',
        amountCents: -1_000,
        original: null,
      },
      {
        line: 3,
        bookingDate: '2027-03-10',
        counterpartyName: 'Druckerei Beispiel',
        reference: 'Posten 2027-03-10',
        type: 'transfer',
        amountCents: -300,
        original: null,
      },
    ],
  },
};

/** An account read with its own column mapping. */
export const customAccount = account({
  id: ID.custom,
  name: 'Konto Beispielbank',
  iban: 'DE48990123451000000001',
  importProfile: 'custom_csv',
});

/** A stored mapping as the API sends it (custom-csv-import.integration.test.ts). */
export const storedMapping: BankImportMapping = {
  id: ID.mapping,
  accountId: ID.custom,
  mapping: {
    version: 1,
    file: { delimiter: ';', encoding: 'utf-8', headerRow: 1, footerRows: 0 },
    dateFormat: 'DD.MM.YYYY',
    decimalSeparator: ',',
    columns: {
      bookingDate: 0,
      valueDate: 1,
      counterpartyName: 2,
      counterpartyIban: null,
      reference: [3],
      currency: null,
    },
    amount: { kind: 'signed', column: 4 },
  },
  header: ['Buchungstag', 'Wertstellung', 'Empfänger', 'Verwendungszweck', 'Betrag'],
  validFrom: '2027-03-01T10:00:00.000Z',
  createdByName: 'Jana Petersen',
};

/** Coverage of the business account as the API sends it: one gap between two statements. */
export const coverageAccount: AccountCoverage = {
  accountId: ID.business,
  name: 'Geschäftskonto',
  hasImports: true,
  covered: [
    { from: '2027-01-01', to: '2027-01-31' },
    { from: '2027-02-15', to: '2027-03-04' },
  ],
  confirmed: [],
  gaps: [{ from: '2027-02-01', to: '2027-02-14', days: 14 }],
  lastCoveredDay: '2027-03-04',
  daysSinceLastCovered: 1,
  stale: false,
};

export const coverage: CoverageResponse = {
  today: '2027-03-05',
  gapDays: 10,
  staleImportDays: 14,
  accounts: [coverageAccount],
};

export const confirmation: CoverageConfirmation = {
  id: '01939c4e-0000-7000-8000-000000000f01',
  accountId: ID.business,
  from: '2027-02-01',
  to: '2027-02-14',
  kind: 'confirmed',
  withdrawsId: null,
  createdAt: NOW,
};

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly accounts?: readonly PaymentAccount[];
  readonly transactions?: readonly Transaction[];
  /** Answers `POST /bank/imports/preview`. */
  readonly previewReply?: () => Response;
  /** Answers `POST /bank/imports`. */
  readonly confirmReply?: () => Response;
  /** Answers `POST /bank/transactions`. */
  readonly recordReply?: (call: RecordedCall) => Response;
  readonly detail?: TransactionDetail;
  /** The stored column mapping of every `custom_csv` account; none by default. */
  readonly mapping?: BankImportMapping | null;
  /** Answers `POST /bank/accounts/:id/import-mapping`. */
  readonly saveMappingReply?: (call: RecordedCall) => Response;
  /** Answers `GET /bank/coverage`; one gap by default. */
  readonly coverage?: CoverageResponse | (() => Response);
  /** Answers `POST /bank/coverage/confirmations`. */
  readonly confirmCoverageReply?: (call: RecordedCall) => Response;
  /** Answers `POST /bank/coverage/confirmations/:id/withdraw`. */
  readonly withdrawCoverageReply?: (call: RecordedCall) => Response;
};

export function backend(options: Backend = {}) {
  const role = options.role ?? 'owner';
  const accounts = options.accounts ?? [business, cash, privateAccount];
  const transactions = options.transactions ?? [rent, coffee];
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
    if (path === '/api/v1/bank/accounts' && call.method === 'GET') {
      return json({
        accounts,
        totalBalanceCents: accounts.reduce((sum, item) => sum + item.balanceCents, 0),
      });
    }
    if (path === '/api/v1/bank/transactions/summary') {
      return json({
        count: transactions.length,
        openCount: transactions.filter((row) => row.state === 'open').length,
        sumCents: transactions.reduce((sum, row) => sum + row.amountCents, 0),
        inCents: 0,
        outCents: transactions.reduce((sum, row) => sum + row.amountCents, 0),
      });
    }
    if (path === '/api/v1/bank/transactions' && call.method === 'GET') {
      return json({ items: transactions });
    }
    if (path === '/api/v1/bank/transactions' && call.method === 'POST') {
      return options.recordReply?.(call) ?? json({ ...rent, accountId: ID.cash }, 201);
    }
    if (/^\/api\/v1\/bank\/transactions\/[^/]+\/ignore$/.test(path) && call.method === 'POST') {
      const body = call.body as { reason?: string; note?: string | null } | undefined;
      return json({
        ...rent,
        state: 'ignored',
        ignoreReason: body?.reason ?? null,
        ignoreNote: body?.note ?? null,
      });
    }
    if (/^\/api\/v1\/bank\/transactions\/[^/]+$/.test(path) && call.method === 'GET') {
      return json(options.detail ?? rentDetail);
    }
    if (/^\/api\/v1\/bank\/accounts\/[^/]+\/import-mapping$/.test(path)) {
      if (call.method === 'GET') return json({ mapping: options.mapping ?? null });
      return options.saveMappingReply?.(call) ?? json(storedMapping, 201);
    }
    if (path === '/api/v1/bank/coverage' && call.method === 'GET') {
      const reply = options.coverage ?? coverage;
      return typeof reply === 'function' ? reply() : json(reply);
    }
    if (path === '/api/v1/bank/coverage/confirmations' && call.method === 'POST') {
      return options.confirmCoverageReply?.(call) ?? json(confirmation, 201);
    }
    if (/^\/api\/v1\/bank\/coverage\/confirmations\/[^/]+\/withdraw$/.test(path)) {
      return (
        options.withdrawCoverageReply?.(call) ??
        json(
          { ...confirmation, id: ID.mapping, kind: 'withdrawn', withdrawsId: confirmation.id },
          201,
        )
      );
    }
    if (path === '/api/v1/bank/imports' && call.method === 'GET') {
      return json({ items: [bankImport] });
    }
    if (path === '/api/v1/bank/imports/preview' && call.method === 'POST') {
      return options.previewReply?.() ?? json(preview);
    }
    if (path === '/api/v1/bank/imports' && call.method === 'POST') {
      return options.confirmReply?.() ?? json(bankImport, 201);
    }
    return apiFailure(500, 'INTERNAL');
  });
}

export async function renderBank(
  initialPath: string,
  network: ReturnType<typeof backend> = backend(),
) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const routes = [
    createRoute({ getParentRoute: () => root, path: '/bank', component: BankPage }),
    createRoute({ getParentRoute: () => root, path: '/bank/import', component: ImportPage }),
    createRoute({
      getParentRoute: () => root,
      path: '/bank/imports',
      component: ImportHistoryPage,
    }),
    createRoute({
      getParentRoute: () => root,
      path: '/bank/record',
      component: RecordTransactionPage,
    }),
  ];
  const router = createRouter({
    routeTree: root.addChildren(routes),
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

/** The searches of the list requests, in order. */
export const listCalls = (network: ReturnType<typeof backend>) =>
  network.calls
    .filter(
      (call) => call.method === 'GET' && new URL(call.url).pathname === '/api/v1/bank/transactions',
    )
    .map((call) => new URL(call.url).searchParams);
