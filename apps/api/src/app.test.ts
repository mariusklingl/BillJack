import { randomBytes } from 'node:crypto';
import { healthResponseSchema } from '@billjack/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from './app.ts';
import { createIdentity } from './kernel/auth/identity.ts';
import { createRuntime } from './kernel/bootstrap.ts';
import { silentLogger } from './kernel/logger.ts';

// The app as main.ts composes it, without a running database: the pool connects lazily and the
// health route needs none. Everything database-backed is covered by the kernel's integration tests.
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
  sessionIdleMs: 12 * 60 * 60 * 1000,
  sessionMaxAgeMs: 14 * 24 * 60 * 60 * 1000,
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

describe('API app', () => {
  it('answers the healthcheck according to the contract', async () => {
    const response = await app.request('/api/v1/health');
    expect(response.status).toBe(200);
    expect(healthResponseSchema.parse(await response.json())).toEqual({ status: 'ok' });
  });

  it('sends the security headers, HSTS in production', async () => {
    const response = await app.request('/api/v1/health');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(response.headers.get('Content-Security-Policy')).toContain("frame-ancestors 'none'");
    expect(response.headers.get('Content-Security-Policy')).not.toContain('unsafe-inline');
    expect(response.headers.get('Strict-Transport-Security')).toMatch(/^max-age=\d+/);
    expect(response.headers.get('X-Request-Id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('answers unknown routes with 404 in the error format', async () => {
    const response = await app.request('/api/v1/does-not-exist');
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error: { code: string; requestId: string } };
    expect(body.error.code).toBe('NOT_FOUND');
    expect(body.error.requestId).toBe(response.headers.get('X-Request-Id'));
  });
});
