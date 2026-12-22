// The AI settings through their routes: the key goes in once and is
// never returned, logged or written in clear; only owners change anything; switching on needs the
// agreement to the transfer of data; a base address is checked against internal addresses (SSRF);
// the connection test speaks through kinds and never shows a text of the provider.
import {
  aiBaseUrlRejectedErrorDetailsSchema,
  aiConnectionTestResponseSchema,
  aiSettingsSchema,
  type AiSettings,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  API_KEY,
  callsOf,
  errorOf,
  everythingStored,
  readJson,
  settingsRequest,
  setUp,
  startAiBed,
  type AiBed,
} from './testing.ts';

let t: AiBed;
/** Every response body of this file, to check that the key never appears in one. */
const bodies: string[] = [];

beforeAll(async () => {
  t = await startAiBed();
}, 180_000);

afterAll(async () => {
  await t?.close();
});

beforeEach(() => {
  t.fake.reset();
  t.policy.allowPrivateHosts = false;
});

async function call(method: string, path: string, options: Parameters<AiBed['call']>[2] = {}) {
  const response = await t.call(method, path, options);
  bodies.push(await response.clone().text());
  return response;
}

const settingsOf = async (response: Response, status = 200): Promise<AiSettings> =>
  aiSettingsSchema.parse(await readJson(response, status));

describe('GET /ai/settings', () => {
  it('answers the defaults before the first save – everything off', async () => {
    const settings = await settingsOf(
      await call('GET', '/ai/settings', { session: t.sessions.ownerB }),
    );
    expect(settings).toEqual({
      provider: 'anthropic',
      model: 'claude-opus-5-5',
      baseUrl: null,
      hasKey: false,
      keyLast4: null,
      enabledCapabilities: [],
      consentGivenAt: null,
      monthlyCallLimit: 200,
      usage: { month: '2027-03', calls: 0 },
      verifiedAt: null,
      updatedAt: null,
    });
  });

  it('is for owners only and needs a session', async () => {
    expect((await call('GET', '/ai/settings')).status).toBe(401);
    expect((await call('GET', '/ai/settings', { session: t.sessions.member })).status).toBe(403);
    expect((await call('GET', '/ai/settings', { session: t.sessions.readonly })).status).toBe(403);
  });
});

describe('PUT/DELETE /ai/settings/key', () => {
  it('stores the key sealed and answers only "stored" with the last four characters', async () => {
    const response = await call('PUT', '/ai/settings/key', {
      session: t.sessions.owner,
      body: { apiKey: `  ${API_KEY} ` },
    });
    const text = await response.clone().text();
    expect(text).not.toContain(API_KEY);
    const settings = await settingsOf(response);
    expect(settings).toMatchObject({ hasKey: true, keyLast4: 'QX7w', verifiedAt: null });

    const [row] = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db.select().from(schema.aiSettings),
    );
    expect(row?.apiKeyEnc).toBeTruthy();
    expect(row?.apiKeyEnc).not.toContain(API_KEY);
    expect(row?.apiKeyKeyVersion).toBe(1);
  });

  it('refuses members, read-only users and malformed keys', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      const response = await call('PUT', '/ai/settings/key', {
        session,
        body: { apiKey: API_KEY },
      });
      expect(response.status).toBe(403);
      expect((await call('DELETE', '/ai/settings/key', { session })).status).toBe(403);
    }
    expect((await call('PUT', '/ai/settings/key', { body: { apiKey: API_KEY } })).status).toBe(401);
    for (const apiKey of ['kurz', 'sk-mit leerzeichen-1234', 'x'.repeat(501)]) {
      const response = await call('PUT', '/ai/settings/key', {
        session: t.sessions.owner,
        body: { apiKey },
      });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
  });

  it('removes the key; without it nothing can be sent', async () => {
    await setUp(t);
    const removed = await settingsOf(
      await call('DELETE', '/ai/settings/key', { session: t.sessions.owner }),
    );
    expect(removed).toMatchObject({ hasKey: false, keyLast4: null });
    const tested = await call('POST', '/ai/settings/test', { session: t.sessions.owner });
    expect(tested.status).toBe(409);
    expect((await errorOf(tested)).code).toBe('AI_KEY_MISSING');
    expect(t.fake.records).toHaveLength(0);
    // Removing twice is no error and no second event.
    expect((await call('DELETE', '/ai/settings/key', { session: t.sessions.owner })).status).toBe(
      200,
    );
  });

  it('two first saves at once end in one row', async () => {
    const responses = await Promise.all(
      [1, 2].map(() =>
        call('PUT', '/ai/settings/key', { session: t.sessions.ownerB, body: { apiKey: API_KEY } }),
      ),
    );
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    const rows = await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
      ctx.db.select().from(schema.aiSettings),
    );
    expect(rows).toHaveLength(1);
    await call('DELETE', '/ai/settings/key', { session: t.sessions.ownerB });
  });
});

describe('PUT /ai/settings', () => {
  it('switching on needs the agreement to the transfer of data', async () => {
    const refused = await call('PUT', '/ai/settings', {
      session: t.sessions.ownerB,
      body: settingsRequest({ enabledCapabilities: ['receipt_extraction'] }),
    });
    expect(refused.status).toBe(409);
    const refusal = await errorOf(refused);
    expect(refusal.code).toBe('AI_CONSENT_REQUIRED');
    expect(refusal.details).toBeUndefined();

    const agreed = await settingsOf(
      await call('PUT', '/ai/settings', {
        session: t.sessions.ownerB,
        body: settingsRequest({
          enabledCapabilities: ['receipt_extraction'],
          acceptDataTransfer: true,
        }),
      }),
    );
    expect(agreed.enabledCapabilities).toEqual(['receipt_extraction']);
    expect(agreed.consentGivenAt).toBe('2027-03-05T09:30:00.000Z');

    // Given once for this address, it holds for later saves.
    const again = await settingsOf(
      await call('PUT', '/ai/settings', {
        session: t.sessions.ownerB,
        body: settingsRequest({ enabledCapabilities: ['receipt_extraction', 'text_draft'] }),
      }),
    );
    expect(again.enabledCapabilities).toEqual(['receipt_extraction', 'text_draft']);

    // Switching everything off is always possible.
    const off = await settingsOf(
      await call('PUT', '/ai/settings', { session: t.sessions.ownerB, body: settingsRequest() }),
    );
    expect(off.enabledCapabilities).toEqual([]);
  });

  it('a new base address needs the agreement again and is checked against internal addresses', async () => {
    await setUp(t);
    const internal = await call('PUT', '/ai/settings', {
      session: t.sessions.owner,
      body: settingsRequest({
        baseUrl: 'https://intern.billjack.example/v1',
        acceptDataTransfer: true,
      }),
    });
    expect(internal.status).toBe(422);
    const error = await errorOf(internal);
    expect(error.code).toBe('AI_BASE_URL_REJECTED');
    expect(aiBaseUrlRejectedErrorDetailsSchema.parse(error.details)).toEqual({
      failure: 'host_not_allowed',
    });
    expect(error.details).toEqual({ failure: 'host_not_allowed' });

    const unknown = await call('PUT', '/ai/settings', {
      session: t.sessions.owner,
      body: settingsRequest({ baseUrl: 'https://unbekannt.billjack.example' }),
    });
    expect(unknown.status).toBe(422);
    expect((await errorOf(unknown)).details).toEqual({ failure: 'host_not_found' });

    for (const baseUrl of [
      'http://gateway.billjack.example',
      'https://nutzer:passwort@gateway.billjack.example',
      'https://gateway.billjack.example/?key=1',
    ]) {
      const response = await call('PUT', '/ai/settings', {
        session: t.sessions.owner,
        body: settingsRequest({ baseUrl }),
      });
      expect(response.status, baseUrl).toBe(400);
    }

    const moved = await call('PUT', '/ai/settings', {
      session: t.sessions.owner,
      body: settingsRequest({
        baseUrl: 'https://gateway.billjack.example/anthropic',
        enabledCapabilities: ['receipt_extraction'],
      }),
    });
    expect(moved.status).toBe(409);
    expect((await errorOf(moved)).code).toBe('AI_CONSENT_REQUIRED');

    const agreed = await settingsOf(
      await call('PUT', '/ai/settings', {
        session: t.sessions.owner,
        body: settingsRequest({
          baseUrl: 'https://gateway.billjack.example/anthropic',
          enabledCapabilities: ['receipt_extraction'],
          acceptDataTransfer: true,
        }),
      }),
    );
    expect(agreed).toMatchObject({
      baseUrl: 'https://gateway.billjack.example/anthropic',
      consentGivenAt: expect.any(String) as string,
      // The key was entered for the provider's own address: it does not move to another one.
      hasKey: false,
      keyLast4: null,
    });
    const untested = await call('POST', '/ai/settings/test', { session: t.sessions.owner });
    expect(untested.status).toBe(409);
    expect((await errorOf(untested)).code).toBe('AI_KEY_MISSING');

    // Private addresses only with the switch (development, tests).
    t.policy.allowPrivateHosts = true;
    const local = await settingsOf(
      await call('PUT', '/ai/settings', {
        session: t.sessions.owner,
        body: settingsRequest({ baseUrl: 'https://intern.billjack.example/v1' }),
      }),
    );
    expect(local.baseUrl).toBe('https://intern.billjack.example/v1');
    expect(local.consentGivenAt).toBeNull();
    await call('PUT', '/ai/settings', { session: t.sessions.owner, body: settingsRequest() });
  });

  it('validates the input and is for owners only', async () => {
    for (const body of [
      settingsRequest({ model: 'gpt-x' as 'claude-opus-5-5' }),
      settingsRequest({ monthlyCallLimit: -1 }),
      settingsRequest({ enabledCapabilities: ['text_draft', 'text_draft'] }),
    ]) {
      const response = await call('PUT', '/ai/settings', { session: t.sessions.owner, body });
      expect(response.status).toBe(400);
    }
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      expect((await call('PUT', '/ai/settings', { session, body: settingsRequest() })).status).toBe(
        403,
      );
    }
  });
});

describe('POST /ai/settings/test', () => {
  it('makes the smallest call with the stored key and marks the settings verified', async () => {
    await setUp(t, { model: 'claude-haiku-5-5' });
    t.fake.queue.push({ output: null });
    const result = aiConnectionTestResponseSchema.parse(
      await readJson(await call('POST', '/ai/settings/test', { session: t.sessions.owner })),
    );
    expect(result).toMatchObject({ ok: true, failure: null });
    expect(result.settings.verifiedAt).not.toBeNull();
    expect(t.fake.records).toEqual([
      { config: { apiKey: API_KEY, baseUrl: null }, request: null, model: 'claude-haiku-5-5' },
    ]);
    // Recorded, but not counted against the limit.
    expect(result.settings.usage.calls).toBe(0);
    const calls = await callsOf(t);
    expect(calls.at(-1)).toMatchObject({ purpose: 'connection_test', status: 'ok' });
  });

  it('reports a refused key as a kind and clears the mark', async () => {
    await setUp(t);
    t.fake.queue.push({ failure: 'auth_failed' });
    const result = aiConnectionTestResponseSchema.parse(
      await readJson(await call('POST', '/ai/settings/test', { session: t.sessions.owner })),
    );
    expect(result).toMatchObject({ ok: false, failure: 'auth_failed' });
    expect(result.settings.verifiedAt).toBeNull();
    const calls = await callsOf(t);
    expect(calls.at(-1)).toMatchObject({ status: 'failed', failureKind: 'auth_failed' });
  });

  it('is for owners only', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      expect((await call('POST', '/ai/settings/test', { session })).status).toBe(403);
    }
    expect(t.fake.records).toHaveLength(0);
  });
});

describe('the key', () => {
  it('appears in no response, no table, no event, no audit entry and no log line', async () => {
    await setUp(t);
    const stored = await everythingStored(t);
    for (const text of [stored, bodies.join('\n'), t.bed.logLines.join('\n')]) {
      expect(text).not.toContain(API_KEY);
      // Not even the part before the last four characters.
      expect(text).not.toContain(API_KEY.slice(0, -4));
    }
  });
});
