// An answer that shows a secret exactly once (a new API token, a webhook signing secret) is never
// kept for an `Idempotency-Key`: not in the table, and not handed out a second time. Found by the
// security review (areas A and B).
import { createApiTokenResponseSchema, webhookWithSecretResponseSchema } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApiAccessBed, type ApiAccessBed } from './testing.ts';

let t: ApiAccessBed;

beforeAll(async () => {
  t = await startApiAccessBed();
}, 180_000);

afterAll(async () => {
  await t?.close();
});

const storedResponses = (): Promise<string> =>
  t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) =>
    JSON.stringify(await ctx.db.select().from(schema.idempotencyKeys)),
  );

describe('one-time secrets and the Idempotency-Key', () => {
  it('keeps no API token in idempotency_keys and refuses the repetition instead of replaying it', async () => {
    const request = () =>
      t.call('POST', '/api-access/tokens', {
        session: t.sessions.owner,
        body: { name: 'Skript mit Schlüssel' },
        headers: { 'Idempotency-Key': 'secret-token-0001' },
      });
    const response = await request();
    expect(response.status).toBe(201);
    const created = createApiTokenResponseSchema.parse(await response.json());
    expect(await storedResponses()).not.toContain(created.secret);

    const again = await request();
    expect(again.status).toBe(409);
    const text = await again.text();
    expect(text).toContain('IDEMPOTENCY_SECRET_NOT_REPLAYED');
    expect(text).not.toContain(created.secret);
    // The request ran exactly once.
    const tokens = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select({ id: schema.apiTokens.id }).from(schema.apiTokens),
    );
    expect(tokens).toHaveLength(1);
  });

  it('keeps no webhook signing secret in idempotency_keys', async () => {
    const response = await t.call('POST', '/api-access/webhooks', {
      session: t.sessions.owner,
      body: { url: 'https://hooks.billjack.example/in', events: ['invoice.paid'] },
      headers: { 'Idempotency-Key': 'secret-hook-0001' },
    });
    expect(response.status).toBe(201);
    const created = webhookWithSecretResponseSchema.parse(await response.json());
    expect(await storedResponses()).not.toContain(created.secret);
  });
});
