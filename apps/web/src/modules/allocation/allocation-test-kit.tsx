// Helpers for the tests of the allocation module: a scripted server that answers by method and
// path, a router with the pages and invented data. The error answers are copied from what the
// API tests of the allocation (3.1a) check – nothing is invented here. Not imported by app code.
import type {
  Allocation,
  AllocationRule,
  Category,
  MatchCandidate,
  PaymentAccount,
  SessionResponse,
  Suggestion,
  Transaction,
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
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import {
  ApiProvider,
  createApi,
  createClient,
  createQueryClient,
  type FetchLike,
} from '../../api/index.ts';
import { Toaster, TooltipProvider } from '../../ui/index.ts';

export type RecordedCall = { url: string; method: string; body: unknown; headers: Headers };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}
export const noContent = (): Response => new Response(null, { status: 204 });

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

export type Handler = (call: RecordedCall) => Response | Promise<Response>;
/** Keys are `"METHOD path"` below `/api/v1/`; `:id` stands for one path segment. */
export type Routes = Record<string, Handler | Response>;

const NOW = '2027-03-05T09:30:00.000Z';
const WORKSPACE_ID = '0190a000-0000-7000-8000-000000000011';

export const ID = {
  business: '01939c4e-0000-7000-8000-000000000a01',
  cash: '01939c4e-0000-7000-8000-000000000a02',
  txInvoice: '01939c4e-0000-7000-8000-000000000b01',
  txFee: '01939c4e-0000-7000-8000-000000000b02',
  txUnknown: '01939c4e-0000-7000-8000-000000000b03',
  invoice1: '01939c4e-0000-7000-8000-000000000e01',
  invoice2: '01939c4e-0000-7000-8000-000000000e02',
  receipt1: '01939c4e-0000-7000-8000-000000000f01',
  catFee: '01939c4e-0000-7000-8000-000000000c01',
  catIncome: '01939c4e-0000-7000-8000-000000000c02',
  catNoDirect: '01939c4e-0000-7000-8000-000000000c03',
  catWithdrawal: '01939c4e-0000-7000-8000-000000000c04',
  sugInvoice: '01939c4e-0000-7000-8000-000000000d01',
  sugFee: '01939c4e-0000-7000-8000-000000000d02',
  alloc1: '01939c4e-0000-7000-8000-000000000a11',
  rule1: '01939c4e-0000-7000-8000-000000000a21',
} as const;

export const sessionFor = (role: WorkspaceRole): SessionResponse => ({
  user: {
    id: '0190a000-0000-7000-8000-000000000001',
    name: 'Jana Petersen',
    email: 'jana@billjack.example',
    initials: 'JP',
    locale: 'de',
    isInstanceAdmin: false,
    twoFactorEnabled: true,
  },
  activeWorkspace: { id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role },
  workspaces: [{ id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role }],
});

export const business: PaymentAccount = {
  id: ID.business,
  name: 'Geschäftskonto',
  kind: 'bank',
  systemKey: null,
  currency: 'EUR',
  iban: 'DE89370400440532013000',
  importProfile: 'n26_csv',
  openingBalanceCents: 0,
  openingDate: '2027-01-01',
  bankBalanceCents: null,
  bankBalanceDate: null,
  archivedAt: null,
  balanceCents: 0,
  bankBalanceDifferenceCents: null,
  transactionCount: 3,
  openCount: 3,
  lastImportAt: NOW,
  createdAt: NOW,
  updatedAt: NOW,
};
export const cash: PaymentAccount = {
  ...business,
  id: ID.cash,
  name: 'Barkasse',
  kind: 'cash',
  iban: null,
  importProfile: null,
};

const line = (patch: Partial<Transaction>): Transaction => ({
  id: ID.txInvoice,
  accountId: ID.business,
  importId: null,
  bookingDate: '2027-03-01',
  valueDate: '2027-03-01',
  counterpartyName: 'Lindenhof Gartenbau',
  counterpartyIban: 'DE44990123453000000005',
  type: 'transfer',
  reference: 'Rechnung RE-2027-001',
  amountCents: 11_900,
  original: null,
  openCents: 11_900,
  state: 'open',
  note: null,
  createdAt: NOW,
  ...patch,
});

export const txInvoice = line({});
export const txFee = line({
  id: ID.txFee,
  bookingDate: '2027-03-02',
  counterpartyName: 'Musterbank AG',
  counterpartyIban: null,
  reference: 'Kontoführung März',
  amountCents: -490,
  openCents: 490,
});
export const txUnknown = line({
  id: ID.txUnknown,
  bookingDate: '2027-03-03',
  counterpartyName: 'Unbekannt GmbH',
  counterpartyIban: null,
  reference: 'Zahlung',
  amountCents: 5_000,
  openCents: 5_000,
});

const category = (patch: Partial<Category>): Category => ({
  id: ID.catFee,
  key: null,
  name: 'Bankgebühren',
  description: null,
  group: 'other',
  direction: 'expense',
  euerPosition: null,
  euerPositionMemo: null,
  placement: { taxYear: 2027, lineNo: 56, kennzahl: '228', label: 'Sonstige', verified: true },
  allowsDirect: true,
  isRecurringDefault: false,
  defaultPrivateSharePct: 0,
  requiredDetails: [],
  isSystem: false,
  isFavorite: false,
  archivedAt: null,
  ...patch,
});
export const catFee = category({});
export const catIncome = category({
  id: ID.catIncome,
  name: 'Sonstige Einnahme',
  direction: 'income',
});
export const catNoDirect = category({ id: ID.catNoDirect, name: 'Software', allowsDirect: false });
export const catWithdrawal = category({
  id: ID.catWithdrawal,
  name: 'Privatentnahme',
  direction: 'private_withdrawal',
});
export const categories: readonly Category[] = [catFee, catIncome, catNoDirect, catWithdrawal];

export const candidate = (patch: Partial<MatchCandidate>): MatchCandidate => ({
  type: 'invoice',
  id: ID.invoice1,
  isCorrection: false,
  number: 'RE-2027-001',
  contactId: null,
  counterpartyName: 'Lindenhof Gartenbau',
  documentDate: '2027-02-15',
  dueDate: '2027-03-01',
  grossCents: 11_900,
  openCents: 11_900,
  kind: 'payment',
  confidence: 95,
  tier: 'sure',
  reasons: [
    { code: 'number_in_reference', points: 60 },
    { code: 'amount_exact', points: 35 },
  ],
  ...patch,
});
export const invoice1 = candidate({});
export const invoice2 = candidate({
  id: ID.invoice2,
  number: 'RE-2027-002',
  grossCents: 5_000,
  openCents: 5_000,
  confidence: 20,
  tier: 'weak',
  reasons: [],
});

export const sureInvoice: Suggestion = {
  id: ID.sugInvoice,
  capability: 'match',
  source: 'rule',
  confidence: 95,
  tier: 'sure',
  subjectType: 'transaction',
  subjectId: ID.txInvoice,
  proposal: { kind: 'match', targets: [{ type: 'invoice', id: ID.invoice1, amountCents: 11_900 }] },
  reasons: [
    { code: 'number_in_reference', points: 60 },
    { code: 'amount_exact', points: 35 },
  ],
  bulkConfirmable: true,
  status: 'open',
  createdAt: NOW,
  decidedAt: null,
};
export const likelyFee: Suggestion = {
  ...sureInvoice,
  id: ID.sugFee,
  confidence: 60,
  tier: 'likely',
  subjectId: ID.txFee,
  proposal: { kind: 'direct', categoryId: ID.catFee, ruleId: ID.rule1 },
  reasons: [{ code: 'rule_matches', points: 60 }],
  bulkConfirmable: false,
};

export const allocation = (patch: Partial<Allocation> = {}): Allocation => ({
  id: ID.alloc1,
  transactionId: ID.txInvoice,
  targetType: 'invoice',
  targetId: ID.invoice1,
  kind: 'payment',
  amountCents: 11_900,
  recognizedOn: '2027-03-01',
  recognizedReason: null,
  source: 'manual',
  ruleId: null,
  suggestionId: null,
  reversesAllocationId: null,
  reversedByAllocationId: null,
  note: null,
  createdAt: NOW,
  ...patch,
});

export const rule = (patch: Partial<AllocationRule> = {}): AllocationRule => ({
  id: ID.rule1,
  name: 'Kontoführung',
  priority: 100,
  conditions: {
    all: [
      { field: 'counterparty_name', op: 'contains', value: 'Musterbank' },
      { field: 'direction', op: 'is', value: 'out' },
    ],
  },
  action: { kind: 'direct', categoryId: ID.catFee },
  autoApply: false,
  active: true,
  hitCount: 3,
  lastHitAt: '2027-02-28T10:00:00.000Z',
  archivedAt: null,
  createdAt: NOW,
  updatedAt: NOW,
  ...patch,
});

export const summary = (count: number, openCount: number) => ({
  count,
  openCount,
  sumCents: 0,
  inCents: 0,
  outCents: 0,
});

export const company = {
  name: 'Nordlicht Webstudio',
  nameAddition: null,
  owner: 'Jana Petersen',
  legalForm: 'Einzelunternehmen',
  street: 'Beispielweg 1',
  zip: '24103',
  city: 'Kiel',
  country: 'DE',
  phone: null,
  email: 'kontakt@billjack.example',
  website: null,
  taxNumber: '12/345/67890',
  vatId: null,
  defaultPaymentTermDays: 14,
  defaultUnitId: null,
  writeoffLimitCents: 100,
  coverageGapDays: 10,
  staleImportDays: 14,
  logo: null,
  ownPrivateIbans: [],
  missing: [],
  updatedAt: NOW,
};

/** What a working workbench answers: the three lines, their suggestions and candidates. */
export function workbenchRoutes(extra: Routes = {}): Routes {
  const lines = [txInvoice, txFee, txUnknown];
  return {
    'GET bank/accounts': json({ accounts: [business, cash] }),
    'GET categories': json({ taxYear: 2027, items: categories }),
    'GET settings/company': json(company),
    'GET allocation/period-locks': json({ items: [] }),
    'POST allocation/suggestions/refresh': json({
      transactions: 3,
      suggestions: 2,
      autoApplied: 0,
    }),
    'GET bank/transactions': json({ items: lines }),
    'GET bank/transactions/summary': json(summary(3, 3)),
    [`GET allocation/transactions/${ID.txInvoice}/suggestions`]: json({ items: [sureInvoice] }),
    [`GET allocation/transactions/${ID.txFee}/suggestions`]: json({ items: [likelyFee] }),
    [`GET allocation/transactions/${ID.txUnknown}/suggestions`]: json({ items: [] }),
    'GET allocation/candidates': (call) => {
      const id = new URL(call.url).searchParams.get('transactionId');
      return json({ items: id === ID.txInvoice ? [invoice1, invoice2] : [] });
    },
    'GET allocation/allocations': json({ items: [] }),
    ...extra,
  };
}

const patternOf = (key: string): RegExp =>
  new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:id/g, '[^/]+')}$`);

export function renderAllocation(
  Page: () => ReactNode,
  options: { path: string; role?: WorkspaceRole; routes?: Routes },
) {
  const { path, role = 'owner', routes = workbenchRoutes() } = options;
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const call: RecordedCall = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
      headers: new Headers(init?.headers),
    };
    calls.push(call);
    const pathname = new URL(url).pathname.replace('/api/v1/', '');
    if (pathname === 'session') return json(sessionFor(role));
    const wanted = `${call.method} ${pathname}`;
    const exact = routes[wanted];
    const match = exact ?? Object.entries(routes).find(([key]) => patternOf(key).test(wanted))?.[1];
    if (match === undefined) return apiFailure(404, 'NOT_FOUND');
    return typeof match === 'function' ? await match(call) : match.clone();
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({
    getParentRoute: () => root,
    path: path.split('?')[0] ?? path,
    component: Page,
  });
  const others = [
    '/allocation',
    '/allocation/lists',
    '/allocation/rules',
    '/bank/import',
    '/receipts/new',
    '/invoices/$invoiceId',
    '/receipts/$receiptId',
  ]
    .filter((other) => other !== path.split('?')[0])
    .map((other) =>
      createRoute({ getParentRoute: () => root, path: other, component: () => null }),
    );
  const router = createRouter({
    routeTree: root.addChildren([page, ...others]),
    history: createMemoryHistory({ initialEntries: [path] }),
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
  return { calls, queryClient, router };
}

export const callsTo = (calls: readonly RecordedCall[], method: string, path: string) =>
  calls.filter((call) => call.method === method && new URL(call.url).pathname.endsWith(path));
