// Helpers for the page tests of the reports module: a scripted server, a router with the
// module's routes and an invented EÜR (calculated by the domain from invented bookings).
// Not imported by app code.
import type {
  EuerEntriesResponse,
  EuerReport,
  EuerSnapshot,
  WorkspaceRole,
  YearEndCheck,
} from '@billjack/contracts';
import { calculateEuer, euerSchemaFor, type EuerBooking } from '@billjack/domain';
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
import { ElsterPage } from './ElsterPage.tsx';
import { EuerPage } from './EuerPage.tsx';
import { YearEndPage } from './YearEndPage.tsx';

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
  invoice: '01939c4e-0000-7000-8000-000000000b01',
  office: '01939c4e-0000-7000-8000-000000000d01',
  hospitality: '01939c4e-0000-7000-8000-000000000d02',
  withdrawal: '01939c4e-0000-7000-8000-000000000d03',
  snapshot: '01939c4e-0000-7000-8000-000000000e01',
  file: '01939c4e-0000-7000-8000-000000000e02',
} as const;

const base = {
  allocationId: null,
  transactionId: null,
  tenDayRule: false,
  positionKey: null,
  privateCents: 0,
  paidPrivately: false,
  taxableDomestic: null,
  refundOfEarlierYear: false,
  giftRecipient: null,
} as const;

const bookings: EuerBooking[] = [
  {
    ...base,
    bookingId: 'b1',
    recognizedOn: '2026-03-10',
    origin: 'invoice',
    categoryId: null,
    amountCents: 1820_00,
    taxableDomestic: true,
  },
  {
    ...base,
    bookingId: 'b2',
    recognizedOn: '2026-05-03',
    origin: 'receipt',
    categoryId: ID.office,
    amountCents: -318_45,
  },
  {
    ...base,
    bookingId: 'b3',
    recognizedOn: '2026-06-12',
    origin: 'receipt',
    categoryId: ID.hospitality,
    amountCents: -100_00,
  },
  {
    ...base,
    bookingId: 'b4',
    recognizedOn: '2026-07-01',
    origin: 'direct',
    categoryId: ID.withdrawal,
    amountCents: -1050_00,
  },
];

/** The invented EÜR 2026 as the API would deliver it. */
export function euerReport(overrides: Partial<EuerReport> = {}): EuerReport {
  const { schema, fallback } = euerSchemaFor(2026);
  const result = calculateEuer({
    schema,
    bookings,
    categories: [
      {
        id: ID.office,
        direction: 'expense',
        euerPosition: 'euer.ba.arbeitsmittel',
        euerPositionMemo: null,
      },
      {
        id: ID.hospitality,
        direction: 'expense',
        euerPosition: 'euer.ba.bewirtung',
        euerPositionMemo: null,
      },
      {
        id: ID.withdrawal,
        direction: 'neutral',
        euerPosition: 'euer.privat.entnahmen',
        euerPositionMemo: null,
      },
    ],
  });
  return {
    taxYear: 2026,
    period: { kind: 'year', from: '2026-01-01', to: '2026-12-31' },
    schema: { taxYear: schema.taxYear, verified: schema.verified, fallback, source: schema.source },
    source: 'live',
    lines: result.lines,
    unassigned: result.unassigned,
    totals: result.totals,
    reconciliation: result.reconciliation,
    elster: result.elster,
    totalTurnoverCents: 1820_00,
    unallocatedTransactions: 0,
    incomeType: 'freelance',
    lock: null,
    ...overrides,
  };
}

export function lineNoOf(positionKey: string): number {
  const line = euerSchemaFor(2026).schema.lines.find((l) => l.positionKey === positionKey);
  if (!line) throw new Error(positionKey);
  return line.lineNo;
}

export const officeEntries: EuerEntriesResponse = {
  lineNo: lineNoOf('euer.ba.arbeitsmittel'),
  valueCents: 318_45,
  nonDeductibleCents: 0,
  items: [
    {
      bookingId: 'b2',
      lineNo: lineNoOf('euer.ba.arbeitsmittel'),
      allocationId: null,
      transactionId: null,
      recognizedOn: '2026-05-03',
      tenDayRule: false,
      origin: 'receipt',
      categoryId: ID.office,
      valueCents: 318_45,
      nonDeductibleCents: 0,
      categoryName: 'Büromaterial',
      document: { type: 'receipt', id: ID.invoice, number: 'R-118' },
      counterpartyName: 'Papierhaus Nord GmbH',
    },
  ],
};

export function yearEndCheck(overrides: Partial<YearEndCheck> = {}): YearEndCheck {
  const report = euerReport();
  return {
    taxYear: 2026,
    closable: true,
    items: [
      { code: 'year_not_over', severity: 'blocker', done: true, count: 0, appliedCount: 0 },
      { code: 'schema_unverified', severity: 'blocker', done: true, count: 0, appliedCount: 0 },
      {
        code: 'unallocated_transactions',
        severity: 'blocker',
        done: true,
        count: 0,
        appliedCount: 0,
      },
      { code: 'drafts', severity: 'blocker', done: true, count: 0, appliedCount: 0 },
      { code: 'unpaid_bank_receipts', severity: 'hint', done: true, count: 0, appliedCount: 0 },
      { code: 'unassigned_categories', severity: 'blocker', done: true, count: 0, appliedCount: 0 },
      { code: 'inconsistencies', severity: 'blocker', done: true, count: 0, appliedCount: 0 },
      { code: 'year_change_payments', severity: 'hint', done: false, count: 1, appliedCount: 2 },
      { code: 'gifts_without_recipient', severity: 'hint', done: true, count: 0, appliedCount: 0 },
    ],
    totals: report.totals,
    deadline: { date: '2027-08-02', moved: true },
    lock: null,
    snapshot: null,
    ...overrides,
  };
}

export const snapshot: EuerSnapshot = {
  id: ID.snapshot,
  taxYear: 2026,
  generatedAt: '2027-03-05T09:30:00.000Z',
  payloadSha256: 'a'.repeat(64),
  pdf: {
    id: ID.file,
    name: 'EÜR 2026.pdf',
    mime: 'application/pdf',
    sizeBytes: 2048,
    sha256: 'b'.repeat(64),
    createdAt: '2027-03-05T09:30:00.000Z',
  },
  totals: euerReport().totals,
};

export type Backend = {
  readonly role?: WorkspaceRole;
  readonly report?: (call: RecordedCall) => Response;
  readonly check?: YearEndCheck;
  readonly close?: (call: RecordedCall) => Response;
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
    if (path === '/api/v1/reports/euer') return options.report?.(call) ?? json(euerReport());
    if (path === '/api/v1/reports/euer/entries') return json(officeEntries);
    if (path === '/api/v1/reports/year-end/2026') return json(options.check ?? yearEndCheck());
    if (path === '/api/v1/reports/year-end/2026/close' && call.method === 'POST') {
      return options.close?.(call) ?? json(snapshot, 201);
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

export async function renderReports(initialPath: string, network: Network = backend()) {
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: network.fetch }));
  const root = createRootRoute();
  const page = (path: string, component: () => React.ReactNode) =>
    createRoute({ getParentRoute: () => root, path, component });
  const router = createRouter({
    routeTree: root.addChildren([
      page('/reports/euer', EuerPage),
      page('/reports/elster', ElsterPage),
      page('/reports/year-end', YearEndPage),
      page('/bank', () => <h1>Bank</h1>),
      page('/receipts/$receiptId', () => <h1>Beleg</h1>),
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
