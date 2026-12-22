// Helpers for the tests of the delivery module: the component inside a memory router with the
// API providers, a role, and a scripted network that answers by method and path. Answers follow
// the contract and the API integration tests (apps/api/src/modules/delivery/*.integration.test.ts).
// Not imported by app code.
import type { MailCompose, MailMessage, SessionResponse, WorkspaceRole } from '@billjack/contracts';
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
export const INVOICE_ID = '0190a000-0000-7000-8000-000000000501';
export const ENTITY = { type: 'invoice' as const, id: INVOICE_ID };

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

export type RecordedCall = { url: string; method: string; body: unknown };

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

/** What `GET /delivery/compose` answers for a finalized invoice and a tested mailbox. */
export function compose(overrides: Partial<MailCompose> = {}): MailCompose {
  return {
    entity: ENTITY,
    blockers: [],
    from: { name: 'Nordlicht Webstudio', email: 'hallo@billjack.example' },
    to: ['buchhaltung@holzwerk.example'],
    cc: [],
    bcc: ['hallo@billjack.example'],
    subject: 'Rechnung RE-1001 von Nordlicht Webstudio',
    body: 'Guten Tag,\n\nanbei die Rechnung RE-1001 über 255,00 €.\n\nViele Grüße\nJana Petersen',
    missingPlaceholders: [],
    attachment: { name: 'Rechnung_RE-1001.pdf', sizeBytes: 84_000 },
    ...overrides,
  };
}

let counter = 0;
export function message(overrides: Partial<MailMessage> = {}): MailMessage {
  counter += 1;
  return {
    id: `0190a000-0000-7000-8000-0000000006${String(counter).padStart(2, '0')}`,
    entity: ENTITY,
    status: 'sent',
    fromName: 'Nordlicht Webstudio',
    fromEmail: 'hallo@billjack.example',
    to: ['buchhaltung@holzwerk.example'],
    cc: [],
    bcc: [],
    subject: 'Rechnung RE-1001 von Nordlicht Webstudio',
    body: 'Guten Tag,\n\nanbei die Rechnung.',
    attachment: {
      fileId: '0190a000-0000-7000-8000-000000000701',
      name: 'Rechnung_RE-1001.pdf',
      sizeBytes: 84_000,
      sha256: 'a'.repeat(64),
    },
    attempts: 1,
    nextAttemptAt: null,
    failure: null,
    sentAt: '2027-03-05T09:31:00.000Z',
    failedAt: null,
    archive: 'stored',
    messageId: '<0190a000@billjack.example>',
    resendOfId: null,
    createdByName: 'Jana Petersen',
    createdAt: '2027-03-05T09:30:00.000Z',
    ...overrides,
  };
}

export type Handler = (call: RecordedCall) => Response | Promise<Response>;
/** Keys are `"METHOD /path"` after `/api/v1/delivery`, query string cut off. */
export type Routes = Record<string, Handler | Response>;

export function renderWithDelivery(
  ui: ReactNode,
  options: { role?: WorkspaceRole; routes: Routes },
) {
  const { role = 'owner', routes } = options;
  const calls: RecordedCall[] = [];
  const fetchLike: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const raw = init?.body;
    const call: RecordedCall = {
      url,
      method: (init?.method ?? 'GET').toUpperCase(),
      body: typeof raw === 'string' ? (JSON.parse(raw) as unknown) : undefined,
    };
    calls.push(call);
    const pathname = new URL(url).pathname.replace('/api/v1/', '');
    if (pathname === 'session') return json(sessionFor(role));
    const handler = routes[`${call.method} ${pathname.replace(/^delivery/, '')}`];
    if (handler === undefined) return apiFailure(404, 'NOT_FOUND');
    return typeof handler === 'function' ? await handler(call) : handler.clone();
  };
  const queryClient = createQueryClient();
  const api = createApi(createClient({ baseUrl: 'http://billjack.example', fetch: fetchLike }));
  const root = createRootRoute();
  const page = createRoute({ getParentRoute: () => root, path: '/', component: () => ui });
  const mail = createRoute({
    getParentRoute: () => root,
    path: '/settings/mail',
    component: () => <h1>Postfach</h1>,
  });
  const router = createRouter({
    routeTree: root.addChildren([page, mail]),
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
