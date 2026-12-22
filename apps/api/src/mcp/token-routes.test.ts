// Which routes an API token reaches. Every mounted route is counted, and the
// list of routes open to tokens – with the scope each needs – is kept here: a route that becomes
// reachable with a token, or needs a different scope, changes this list and shows up in review.
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.ts';
import { createIdentity } from '../kernel/auth/identity.ts';
import { createRuntime } from '../kernel/bootstrap.ts';
import { silentLogger } from '../kernel/logger.ts';
import { listRoutes } from '../kernel/registry/registry.ts';

// The app as main.ts composes it, without a database (nothing is called).
const { runtime, database } = createRuntime({
  databaseUrl: 'postgres://billjack_app:unused@127.0.0.1:1/billjack',
  fileStorageRoot: '/nonexistent/billjack-files',
  masterKeys: new Map([[1, randomBytes(32)]]),
  logger: silentLogger,
  jobs: { send: () => Promise.reject(new Error('no queue in this test')) },
});
const identity = createIdentity(runtime, {
  secret: randomBytes(32).toString('base64url'),
  publicUrl: 'https://billjack.example',
  production: true,
  sessionIdleMs: 60_000,
  sessionMaxAgeMs: 60_000,
  setupToken: undefined,
  breachCheck: false,
});
const app = createApp({
  runtime,
  identity,
  sessions: identity.sessions,
  publicUrl: 'https://billjack.example',
  production: true,
});

afterAll(async () => {
  await database.close();
});

const TOKEN_REACHABLE = [
  'GET /api/v1/contacts read',
  'POST /api/v1/contacts draft',
  'GET /api/v1/contacts/:id read',
  'PATCH /api/v1/contacts/:id draft',
  'POST /api/v1/contacts/:id/archive draft',
  'POST /api/v1/contacts/:id/unarchive draft',
  'GET /api/v1/products read',
  'POST /api/v1/products draft',
  'GET /api/v1/products/:id read',
  'PATCH /api/v1/products/:id draft',
  'POST /api/v1/products/:id/archive draft',
  'POST /api/v1/products/:id/unarchive draft',
  'GET /api/v1/categories read',
  'GET /api/v1/categories/euer-positions read',
  'GET /api/v1/invoices read',
  'GET /api/v1/invoices/summary read',
  'GET /api/v1/invoices/contact-defaults read',
  'GET /api/v1/invoices/editor-context read',
  'POST /api/v1/invoices draft',
  'GET /api/v1/invoices/:id read',
  'PUT /api/v1/invoices/:id draft',
  'DELETE /api/v1/invoices/:id draft',
  'GET /api/v1/invoices/:id/check read',
  'POST /api/v1/invoices/:id/finalize finalize',
  'POST /api/v1/invoices/:id/duplicate draft',
  'GET /api/v1/invoices/:id/pdf read',
  'GET /api/v1/invoices/:id/e-invoice read',
  'POST /api/v1/invoices/:id/e-invoice finalize',
  'GET /api/v1/invoices/:id/e-invoice/xml read',
  'GET /api/v1/bank/accounts read',
  'POST /api/v1/bank/accounts bank',
  'GET /api/v1/bank/accounts/:id read',
  'PATCH /api/v1/bank/accounts/:id bank',
  'POST /api/v1/bank/accounts/:id/archive bank',
  'POST /api/v1/bank/accounts/:id/unarchive bank',
  // Statement coverage: reading `read`, confirming and taking back `bank`.
  'GET /api/v1/bank/coverage read',
  'POST /api/v1/bank/coverage/confirmations bank',
  'POST /api/v1/bank/coverage/confirmations/:id/withdraw bank',
  'POST /api/v1/bank/imports/preview bank',
  'POST /api/v1/bank/imports bank',
  'GET /api/v1/bank/imports read',
  'GET /api/v1/bank/imports/:id read',
  'GET /api/v1/bank/imports/:id/file read',
  'GET /api/v1/bank/transactions read',
  'GET /api/v1/bank/transactions/summary read',
  'POST /api/v1/bank/transactions bank',
  'GET /api/v1/bank/transactions/:id read',
  'PATCH /api/v1/bank/transactions/:id bank',
  'POST /api/v1/bank/transactions/:id/ignore bank',
  'POST /api/v1/bank/transactions/:id/unignore bank',
  'GET /api/v1/receipts read',
  'GET /api/v1/receipts/summary read',
  'POST /api/v1/receipts draft',
  'POST /api/v1/receipts/upload draft',
  'GET /api/v1/receipts/:id read',
  'PUT /api/v1/receipts/:id draft',
  'DELETE /api/v1/receipts/:id draft',
  'GET /api/v1/receipts/:id/file read',
  'PUT /api/v1/receipts/:id/file draft',
  'DELETE /api/v1/receipts/:id/file draft',
  'GET /api/v1/receipts/:id/check read',
  'POST /api/v1/receipts/:id/finalize finalize',
  'POST /api/v1/receipts/:id/cancel finalize',
  'GET /api/v1/delivery/messages read',
  'POST /api/v1/delivery/messages send',
  'POST /api/v1/delivery/messages/:id/resend send',
  'GET /api/v1/corrections read',
  'GET /api/v1/corrections/source read',
  'POST /api/v1/corrections/cancel finalize',
  'POST /api/v1/corrections draft',
  'GET /api/v1/corrections/:id read',
  'PUT /api/v1/corrections/:id draft',
  'DELETE /api/v1/corrections/:id draft',
  'GET /api/v1/corrections/:id/check read',
  'POST /api/v1/corrections/:id/finalize finalize',
  'GET /api/v1/corrections/:id/pdf read',
  'POST /api/v1/mcp read',
  'GET /api/v1/mcp read',
  'DELETE /api/v1/mcp read',
  'GET /api/v1/allocation/allocations read',
  'POST /api/v1/allocation/allocations bank',
  'POST /api/v1/allocation/allocations/direct bank',
  'POST /api/v1/allocation/allocations/close bank',
  'GET /api/v1/allocation/allocations/:id read',
  'POST /api/v1/allocation/allocations/:id/reverse bank',
  'GET /api/v1/allocation/allocations/:id/rule-draft read',
  'GET /api/v1/allocation/transactions/:id/suggestions read',
  'GET /api/v1/allocation/candidates read',
  'POST /api/v1/allocation/suggestions/refresh bank',
  'POST /api/v1/allocation/suggestions/confirm bank',
  'POST /api/v1/allocation/suggestions/:id/reject bank',
  // Rules book on their own: a token reads them, a person changes them.
  'GET /api/v1/allocation/rules read',
  'GET /api/v1/allocation/rules/:id read',
  'GET /api/v1/allocation/worklists/transactions read',
  'GET /api/v1/allocation/worklists/receipts read',
  'GET /api/v1/allocation/period-locks read',
  // Recurring invoices bill and send on their own: read only.
  'GET /api/v1/recurring read',
  'GET /api/v1/recurring/summary read',
  'GET /api/v1/recurring/attention read',
  'GET /api/v1/recurring/:id read',
  'GET /api/v1/recurring/:id/runs read',
  // The global search reads; rebuilding the index and the timelines are for people.
  'GET /api/v1/search read',
  // Reports: figures are readable; exports and closing a year need a person.
  'GET /api/v1/reports/euer read',
  'GET /api/v1/reports/euer/entries read',
  'GET /api/v1/reports/reverse-charge read',
  'GET /api/v1/reports/year-end/:year read',
  'GET /api/v1/reports/snapshots read',
  // The overview and the worklist read what the modules own; they change nothing.
  'GET /api/v1/dashboard read',
  'GET /api/v1/dashboard/work-items read',
  // Fixed assets: list, detail, form prefill and register are readable; creating, changing,
  // disposing, removing, booking and the PDF export need a person.
  'GET /api/v1/assets read',
  'GET /api/v1/assets/prefill read',
  'GET /api/v1/assets/register read',
  'GET /api/v1/assets/:id read',
  // Offers (7.4): drafts and "In Rechnung umwandeln" with `draft`, finalizing and the customer's
  // decision with `finalize`; sending goes through /delivery (`send`).
  'GET /api/v1/offers read',
  'GET /api/v1/offers/summary read',
  'POST /api/v1/offers draft',
  'GET /api/v1/offers/:id read',
  'PUT /api/v1/offers/:id draft',
  'DELETE /api/v1/offers/:id draft',
  'GET /api/v1/offers/:id/check read',
  'POST /api/v1/offers/:id/finalize finalize',
  'POST /api/v1/offers/:id/accept finalize',
  'POST /api/v1/offers/:id/reject finalize',
  'POST /api/v1/offers/:id/revise draft',
  'POST /api/v1/offers/:id/convert draft',
  'GET /api/v1/offers/:id/pdf read',
  // Dunning: the levels are settings and stay with people.
  'GET /api/v1/dunning/candidates read',
  'GET /api/v1/dunning/notices read',
  'POST /api/v1/dunning/notices finalize',
  'GET /api/v1/dunning/notices/:id read',
  'GET /api/v1/dunning/notices/:id/pdf read',
  // The tax reserve: its figures and the notices are readable; the rate and notices need a person.
  'GET /api/v1/tax-reserve read',
  'GET /api/v1/tax-reserve/notices read',
  // The inbox (7.3): the list "Eingang", an entry and its original are readable; settings name
  // the folders of the mailbox, fetching and discarding need a person.
  'GET /api/v1/inbox/items read',
  'GET /api/v1/inbox/items/:id read',
  'GET /api/v1/inbox/items/:id/file read',
];

describe('routes reachable with an API token', () => {
  const routes = listRoutes(app);

  it('counts every mounted route', () => {
    expect(routes).toHaveLength(278);
  });

  it('keeps the list of token routes and their scopes', () => {
    const reachable = routes.flatMap((route) => {
      if (route.access.kind === 'token')
        return [`${route.method} ${route.path} ${route.access.scope}`];
      if (route.access.kind === 'workspace' && route.access.token !== undefined) {
        return [`${route.method} ${route.path} ${route.access.token}`];
      }
      return [];
    });
    // Compared as sets: the order of the modules says nothing about what a token reaches.
    expect([...reachable].sort()).toEqual([...TOKEN_REACHABLE].sort());
  });

  it('never opens settings, members, tokens, webhooks, mail account, audit or instance routes', () => {
    const closed =
      /^\/api\/v1\/(settings|workspace|api-access|session|auth|setup|instance|invitations|audit|delivery\/account)/;
    const open = TOKEN_REACHABLE.map((line) => line.split(' ')[1] ?? '');
    expect(open.filter((path) => closed.test(path))).toEqual([]);
  });

  it('never lets a token reach a route that needs a fresh password check', () => {
    const both = routes.filter(
      (route) =>
        route.access.kind === 'workspace' &&
        route.access.token !== undefined &&
        route.access.reauth === true,
    );
    expect(both).toEqual([]);
  });
});

describe('GET /api/v1/openapi.json', () => {
  it('describes exactly the token routes, with scopes and input schemas', async () => {
    const response = await app.request('/api/v1/openapi.json');
    expect(response.status).toBe(200);
    const document = (await response.json()) as {
      openapi: string;
      servers: { url: string }[];
      paths: Record<string, Record<string, Record<string, unknown>>>;
    };
    expect(document.openapi).toBe('3.1.0');
    expect(document.servers).toEqual([{ url: 'https://billjack.example' }]);
    const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(
        ([method, operation]) =>
          `${method.toUpperCase()} ${path.replace(/\{(\w+)\}/g, ':$1')} ${String(operation['x-billjack-scope'])}`,
      ),
    );
    expect(operations.sort()).toEqual([...TOKEN_REACHABLE].sort());

    const finalize = document.paths['/api/v1/invoices/{id}/finalize']?.['post'];
    expect(finalize?.['parameters']).toEqual([
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    ]);
    expect(JSON.stringify(finalize?.['requestBody'])).toContain('"revision"');
    const list = document.paths['/api/v1/contacts']?.['get'];
    expect(list?.['parameters']).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'q', in: 'query', required: false }),
      ]),
    );
    expect(JSON.stringify(document)).not.toContain('/settings');
  });
});
