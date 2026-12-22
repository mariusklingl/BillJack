// Helpers for the tests of the data takeover: a small fake server (session, summary, analyze,
// preview, import, old invoices, start numbers), a router and the API providers. The answers
// follow the contract; error bodies are the ones of the API's integration test. Not imported by
// app code.
import type {
  ImportAnalysis,
  ImportReport,
  MigrationSummary,
  SessionResponse,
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

const WORKSPACE_ID = '0190a000-0000-7000-8000-000000000011';

export type RecordedCall = {
  url: string;
  method: string;
  /** JSON bodies parsed; multipart bodies as `{ field: value | "file:<name>" }`. */
  body: unknown;
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

export const apiError = (status: number, code: string, details?: Record<string, unknown>) =>
  json(
    { error: { code, message: 'x', requestId: 'req-1', ...(details ? { details } : {}) } },
    status,
  );

const LAYOUT = { encoding: 'utf-8', delimiter: ';', headerRow: 1, footerRows: 0 } as const;

export const CONTACTS_CSV = 'Nr;Firma;PLZ\nK-1;Tischlerei Holzwerk GmbH;24143\n';

export function analysis(overrides: Partial<ImportAnalysis> = {}): ImportAnalysis {
  return {
    sha256: 'a'.repeat(64),
    layout: LAYOUT,
    header: ['Nr', 'Firma', 'PLZ'],
    samples: [['K-1', 'Tischlerei Holzwerk GmbH', '24143']],
    rowCount: 1,
    suggestion: {
      file: LAYOUT,
      dateFormat: 'DD.MM.YYYY',
      decimalSeparator: ',',
      fields: { number: [0], organizationName: [1], zip: [2] },
    },
    ...overrides,
  };
}

export function report(overrides: Partial<ImportReport> = {}): ImportReport {
  return {
    kind: 'contacts',
    dryRun: true,
    totals: { rows: 3, create: 1, duplicate: 1, invalid: 1 },
    lines: [
      { line: 3, outcome: 'invalid', reason: 'email_invalid' },
      { line: 4, outcome: 'duplicate', reason: 'number_exists' },
      { line: 2, outcome: 'create', reason: null },
    ],
    truncated: false,
    openSumCents: null,
    legacyRows: [],
    runId: null,
    ...overrides,
  };
}

export function summary(overrides: Partial<MigrationSummary> = {}): MigrationSummary {
  return {
    legacy: { count: 0, grossCents: 0, openCents: 0 },
    sequences: [
      { type: 'invoice', format: 'RE-%NUMBER', nextValue: 1001, settable: true },
      { type: 'correction', format: 'RK-%NUMBER', nextValue: 1001, settable: true },
      { type: 'contact', format: 'K-%NUMBER', nextValue: 1005, settable: false },
      { type: 'product', format: 'P-%NUMBER', nextValue: 1001, settable: true },
    ],
    runs: [],
    ...overrides,
  };
}

const user = {
  id: '0190a000-0000-7000-8000-000000000001',
  name: 'Jana Petersen',
  email: 'jana@billjack.example',
  initials: 'JP',
  locale: 'de',
  isInstanceAdmin: false,
  twoFactorEnabled: true,
};

const sessionFor = (role: WorkspaceRole): SessionResponse => ({
  user,
  activeWorkspace: { id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role },
  workspaces: [{ id: WORKSPACE_ID, name: 'Nordlicht Webstudio', role }],
});

export type FakeOptions = {
  role?: WorkspaceRole;
  summary?: MigrationSummary;
  analysis?: ImportAnalysis;
  /** Answer of the dry run and of the import. */
  preview?: ImportReport;
  imported?: ImportReport;
  /** Replaces the answer of a route, keyed `"METHOD /path"` (after `/api/v1/migration`). */
  overrides?: Record<string, () => Response>;
};

function bodyOf(raw: unknown): unknown {
  if (typeof raw === 'string') return JSON.parse(raw) as unknown;
  if (raw instanceof FormData) {
    const out: Record<string, string> = {};
    for (const [key, value] of raw.entries()) {
      out[key] = typeof value === 'string' ? value : `file:${value.name}`;
    }
    return out;
  }
  return undefined;
}

/** Renders `ui` at `/` in the providers. */
export function renderWithMigration(ui: ReactNode, options: FakeOptions = {}) {
  const { role = 'owner', overrides = {} } = options;
  const calls: RecordedCall[] = [];
  let legacyCount = 0;
  const fetchLike: FetchLike = (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const method = (init?.method ?? 'GET').toUpperCase();
    calls.push({ url, method, body: bodyOf(init?.body) });
    const { pathname } = new URL(url);
    const path = pathname.replace('/api/v1/', '');
    if (path === 'session') return Promise.resolve(json(sessionFor(role)));
    const route = path.replace(/^migration/, '');
    const override = overrides[`${method} ${route}`];
    if (override) return Promise.resolve(override());
    if (method === 'GET' && route === '/summary') {
      return Promise.resolve(json(options.summary ?? summary()));
    }
    if (method === 'POST' && route === '/analyze') {
      return Promise.resolve(json(options.analysis ?? analysis()));
    }
    if (method === 'POST' && route === '/preview') {
      return Promise.resolve(json(options.preview ?? report()));
    }
    if (method === 'POST' && route === '/import') {
      return Promise.resolve(
        json(
          options.imported ??
            report({ dryRun: false, runId: '0190a000-0000-7000-8000-000000000901' }),
          201,
        ),
      );
    }
    if (method === 'POST' && route === '/legacy-invoices') {
      legacyCount += 1;
      const fields = bodyOf(init?.body) as Record<string, string>;
      return Promise.resolve(
        json(
          {
            outcome: 'created',
            invoiceId: `0190a000-0000-7000-8000-0000000009${String(legacyCount).padStart(2, '0')}`,
            number: fields['number'],
          },
          201,
        ),
      );
    }
    if (method === 'POST' && route === '/number-sequences') {
      const request = bodyOf(init?.body) as { type: string; nextValue: number };
      return Promise.resolve(
        json({
          type: request.type,
          format: 'RE-%NUMBER',
          nextValue: request.nextValue,
          settable: true,
        }),
      );
    }
    return Promise.resolve(apiError(500, 'INTERNAL'));
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: '/', component: () => ui });
  const others = ['/settings/migration', '/settings/company', '/settings/tax-status'].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: () => <h1>Seite {path}</h1> }),
  );
  const router = createRouter({
    routeTree: root.addChildren([page, ...others]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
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
  return { calls, router };
}
