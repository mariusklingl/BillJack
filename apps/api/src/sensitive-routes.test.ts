// Which routes need a fresh check of password and second factor (`reauth`), and which answers
// carry a one-time secret (`secretResponse`). Both lists are kept here: a sensitive route that
// loses its protection, or a new one that should have it, shows up in review.
import { randomBytes } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { createIdentity } from './kernel/auth/identity.ts';
import { createRuntime } from './kernel/bootstrap.ts';
import { silentLogger } from './kernel/logger.ts';
import { listRoutes } from './kernel/registry/registry.ts';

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

const routes = listRoutes(app).map((route) => ({
  name: `${route.method} ${route.path}`,
  access: route.access,
}));

const flagged = (flag: 'reauth' | 'secretResponse'): string[] =>
  routes
    .filter((route) => (route.access as Record<string, unknown>)[flag] === true)
    .map((route) => route.name)
    .sort();

describe('sensitive routes', () => {
  it('these routes need a fresh check of password and second factor', () => {
    expect(flagged('reauth')).toMatchInlineSnapshot(`
      [
        "DELETE /api/v1/ai/settings/key",
        "DELETE /api/v1/workspace/invitations/:id",
        "DELETE /api/v1/workspace/members/:userId",
        "PATCH /api/v1/api-access/webhooks/:id",
        "PATCH /api/v1/workspace/members/:userId",
        "POST /api/v1/api-access/tokens",
        "POST /api/v1/api-access/webhooks",
        "POST /api/v1/api-access/webhooks/:id/rotate-secret",
        "POST /api/v1/export/full",
        "POST /api/v1/instance/users/:id/disable",
        "POST /api/v1/instance/workspaces",
        "POST /api/v1/instance/workspaces/:id/disable",
        "POST /api/v1/migration/number-sequences",
        "POST /api/v1/workspace/invitations",
        "PUT /api/v1/ai/settings/key",
        "PUT /api/v1/delivery/account",
        "PUT /api/v1/settings/number-sequences/:type",
      ]
    `);
  });

  it('these answers carry a one-time secret and are never stored for an Idempotency-Key', () => {
    expect(flagged('secretResponse')).toMatchInlineSnapshot(`
      [
        "POST /api/v1/api-access/tokens",
        "POST /api/v1/api-access/webhooks",
        "POST /api/v1/api-access/webhooks/:id/rotate-secret",
        "POST /api/v1/export/jobs/:id/ticket",
        "POST /api/v1/workspace/invitations",
      ]
    `);
  });

  it('no route with reauth is open to API tokens', () => {
    const both = routes.filter((route) => {
      const access = route.access as Record<string, unknown>;
      return access['reauth'] === true && access['token'] !== undefined;
    });
    expect(both).toEqual([]);
  });
});
