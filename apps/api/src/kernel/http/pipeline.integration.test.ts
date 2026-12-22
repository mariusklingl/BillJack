// Acceptance: HTTP pipeline – origin check, rate limits, error format, body limit, logging
// without secrets, idempotency (docs/security.md §4–§6).
import { errorResponseSchema } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeApp } from '../app-factory.ts';
import { createProbeModule } from '../testing/probe-module.ts';
import { TEST_SESSION_HEADER } from '../testing/test-sessions.ts';
import { PUBLIC_ORIGIN, startTestbed, TEST_SECRET_KEY, type Testbed } from '../testing/testbed.ts';
import { JSON_BODY_LIMIT_BYTES } from './pipeline.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

const errorOf = async (response: Response) =>
  errorResponseSchema.parse(await response.json()).error;

describe('origin check (CSRF)', () => {
  it('rejects state-changing requests without or with a foreign Origin (403 ORIGIN_REJECTED)', async () => {
    const session = bed.signIn(bed.users.owner);
    for (const origin of [null, 'https://evil.example', 'http://billjack.example', 'null']) {
      const response = await bed.request('/api/v1/probe/items', {
        method: 'POST',
        session,
        origin,
        body: { name: 'Fremd' },
      });
      expect(response.status).toBe(403);
      expect((await errorOf(response)).code).toBe('ORIGIN_REJECTED');
    }
  });

  it('accepts the instance origin and does not check reads', async () => {
    const session = bed.signIn(bed.users.owner);
    const ok = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      origin: PUBLIC_ORIGIN,
      body: { name: 'Eigen' },
    });
    expect(ok.status).toBe(201);
    const read = await bed.request('/api/v1/probe/sequences', {
      session,
      origin: 'https://evil.example',
    });
    expect(read.status).toBe(200);
  });
});

describe('rate limits', () => {
  const limitedApp = () =>
    composeApp(
      {
        runtime: bed.runtime,
        identity: bed.identity,
        sessions: bed.sessions,
        publicUrl: PUBLIC_ORIGIN,
        production: false,
        clientIp: (c) => c.req.header('x-test-ip') ?? '192.0.2.10',
        rateLimits: {
          ip: { limit: 3, windowSeconds: 60 },
          session: { limit: 2, windowSeconds: 30 },
        },
      },
      [createProbeModule().module],
    );

  it('answers 429 with retryAfterSeconds once an IP exceeds its limit', async () => {
    const app = limitedApp();
    const statuses: number[] = [];
    let last: Response | undefined;
    for (let i = 0; i < 4; i += 1) {
      last = await app.request('/api/v1/health', { headers: { 'x-test-ip': '198.51.100.7' } });
      statuses.push(last.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    const error = await errorOf(last ?? new Response());
    expect(error.code).toBe('RATE_LIMITED');
    const retryAfter: unknown = error.details?.['retryAfterSeconds'];
    expect(typeof retryAfter === 'number' && retryAfter > 0).toBe(true);
    expect(Number(last?.headers.get('Retry-After'))).toBeGreaterThan(0);
    // Another address is not affected.
    expect(
      (await app.request('/api/v1/health', { headers: { 'x-test-ip': '198.51.100.8' } })).status,
    ).toBe(200);
  });

  it('limits a session across addresses', async () => {
    const app = limitedApp();
    const session = bed.signIn(bed.users.owner);
    const statuses: number[] = [];
    for (let i = 0; i < 3; i += 1) {
      const response = await app.request('/api/v1/probe/me', {
        headers: { [TEST_SESSION_HEADER]: session, 'x-test-ip': `203.0.113.${i + 1}` },
      });
      statuses.push(response.status);
    }
    expect(statuses).toEqual([200, 200, 429]);
  });
});

describe('errors', () => {
  it('answers unknown errors with 500 INTERNAL, no stack and no details', async () => {
    const session = bed.signIn(bed.users.owner);
    const response = await bed.request('/api/v1/probe/fail', { method: 'POST', session });
    expect(response.status).toBe(500);
    const text = await response.text();
    const error = errorResponseSchema.parse(JSON.parse(text)).error;
    expect(error).toMatchObject({ code: 'INTERNAL', message: 'Internal server error' });
    expect(error.details).toBeUndefined();
    expect(error.requestId).toBe(response.headers.get('X-Request-Id'));
    expect(text).not.toMatch(/probe failure|DE00|nordlicht|at .*\.ts/);
  });

  it('maps SQLSTATE BJ001 to 409 IMMUTABLE', async () => {
    // The trigger on number_sequences refuses lowering a range that handed out a number (BJ001).
    const { numbering } = await import('../numbering/numbering.ts');
    await bed.inWorkspace(bed.workspaces.a, (ctx) => numbering.next(ctx, 'contact'));
    const { errorResponse } = await import('./error-response.ts');
    const error = await bed
      .inWorkspace(bed.workspaces.a, async (ctx) => {
        const { schema } = await import('@billjack/db');
        await ctx.db.update(schema.numberSequences).set({ nextValue: 1 });
      })
      .catch((caught: unknown) => caught);
    const response = errorResponse(error, 'req-test', bed.runtime.logger);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('IMMUTABLE');
  });

  it('maps a unique violation no module ruled out to 409 CONFLICT, never to 500', async () => {
    const { errorResponse } = await import('./error-response.ts');
    const { schema } = await import('@billjack/db');
    const { numbering } = await import('../numbering/numbering.ts');
    const error = await bed
      .inWorkspace(bed.workspaces.a, async (ctx) => {
        // The range of the contacts exists after the first number – a second row for it collides.
        await numbering.next(ctx, 'contact');
        await ctx.db.insert(schema.numberSequences).values({
          workspaceId: ctx.workspaceId,
          type: 'contact',
          format: 'P-%NUMBER',
          nextValue: 1,
        });
      })
      .catch((caught: unknown) => caught);
    const response = errorResponse(error, 'req-test', bed.runtime.logger);
    expect(response.status).toBe(409);
    const text = await response.text();
    expect(errorResponseSchema.parse(JSON.parse(text)).error.code).toBe('CONFLICT');
    // Nothing of the database shows: no constraint, no table, no value.
    expect(text).not.toMatch(/number_sequences|P-%NUMBER|duplicate key/);
  });

  it('rejects bodies above the JSON limit (413)', async () => {
    const session = bed.signIn(bed.users.owner);
    const response = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      body: { name: 'x'.repeat(JSON_BODY_LIMIT_BYTES + 10) },
    });
    expect(response.status).toBe(413);
    expect((await errorOf(response)).code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('writes no secret, IBAN, mail address or body into the log', async () => {
    const session = bed.signIn(bed.users.owner);
    await bed.request('/api/v1/probe/fail', { method: 'POST', session });
    await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      body: { name: 'Geheim IBAN DE00123456789012345678' },
    });
    const log = bed.logLines.join('\n');
    expect(log).toContain('"level":"error"');
    expect(log).toContain('[IBAN]');
    expect(log).not.toContain('DE00123456789012345678');
    expect(log).not.toContain('jana@nordlicht.example');
    expect(log).not.toContain(TEST_SECRET_KEY.toString('base64'));
    expect(log).not.toContain('Geheim');
    expect(log).not.toContain(session);
  });
});

describe('Idempotency-Key', () => {
  it('replays the stored response for the same request', async () => {
    const session = bed.signIn(bed.users.owner);
    const send = () =>
      bed.request('/api/v1/probe/items', {
        method: 'POST',
        session,
        body: { name: 'Einmalig' },
        headers: { 'Idempotency-Key': 'create-item-0001' },
      });
    const first = await send();
    const second = await send();
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(await second.json()).toEqual(await first.json());
    expect(second.headers.get('Idempotent-Replayed')).toBe('true');
    await bed.settle();
    const created = bed.probe.state.recorded.length;
    await send();
    await bed.settle();
    expect(bed.probe.state.recorded.length).toBe(created);
  });

  it('answers 409 IDEMPOTENCY_KEY_REUSED for the same key with other content', async () => {
    const session = bed.signIn(bed.users.owner);
    const headers = { 'Idempotency-Key': 'create-item-0002' };
    expect(
      (
        await bed.request('/api/v1/probe/items', {
          method: 'POST',
          session,
          headers,
          body: { name: 'A' },
        })
      ).status,
    ).toBe(201);
    const reused = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      headers,
      body: { name: 'B' },
    });
    expect(reused.status).toBe(409);
    expect((await errorOf(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('answers 409 CONFLICT while the first request is still running', async () => {
    const session = bed.signIn(bed.users.owner);
    let release: () => void = () => undefined;
    bed.probe.state.gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const headers = { 'Idempotency-Key': 'slow-request-0001' };
    const first = bed.request('/api/v1/probe/items/slow', { method: 'POST', session, headers });
    await new Promise((resolve) => setTimeout(resolve, 200));
    const second = await bed.request('/api/v1/probe/items/slow', {
      method: 'POST',
      session,
      headers,
    });
    expect(second.status).toBe(409);
    expect((await errorOf(second)).code).toBe('CONFLICT');
    release();
    expect((await first).status).toBe(201);
    bed.probe.state.gate = Promise.resolve();
  });

  it('frees the key when the request failed, so a retry runs again', async () => {
    const session = bed.signIn(bed.users.owner);
    const headers = { 'Idempotency-Key': 'failing-request-0001' };
    expect(
      (await bed.request('/api/v1/probe/fail', { method: 'POST', session, headers })).status,
    ).toBe(500);
    expect(
      (await bed.request('/api/v1/probe/fail', { method: 'POST', session, headers })).status,
    ).toBe(500);
  });

  it('rejects malformed keys', async () => {
    const session = bed.signIn(bed.users.owner);
    const response = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      body: { name: 'x' },
      headers: { 'Idempotency-Key': 'kurz' },
    });
    expect(response.status).toBe(400);
  });
});
