import { describe, expect, it, vi } from 'vitest';
import { createApi } from './calls.ts';
import { createClient } from './client.ts';
import { ApiError } from './error.ts';
import { apiFailure, json, noContent, scriptedFetch } from './testing.ts';

const BASE = 'https://billjack.example';

function setup(
  replies: Parameters<typeof scriptedFetch>,
  hooks: Parameters<typeof createClient>[0]['hooks'] = {},
) {
  const network = scriptedFetch(...replies);
  const api = createApi(createClient({ baseUrl: BASE, fetch: network.fetch, hooks }));
  return { api, calls: network.calls };
}

const SESSION = {
  user: {
    id: '0192d8a0-0000-7000-8000-000000000001',
    name: 'Jana Petersen',
    email: 'jana@nordlicht-webstudio.example',
    initials: 'JP',
    locale: 'de-DE',
    isInstanceAdmin: true,
    twoFactorEnabled: true,
  },
  workspaces: [],
};

describe('API client', () => {
  it('reads an answer and checks it against the contract schema', async () => {
    const { api, calls } = setup([json(SESSION)]);
    const session = await api.session.get();
    expect(session.user.name).toBe('Jana Petersen');
    expect(calls[0]).toMatchObject({ method: 'GET', url: `${BASE}/api/v1/session` });
  });

  it('turns an answer that breaks the contract into INVALID_RESPONSE – without copying the body', async () => {
    const { api } = setup([
      json({ user: { name: 'Jana Petersen', email: 'nicht-geheim@x.example' } }),
    ]);
    const error = await api.session.get().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ code: 'INVALID_RESPONSE', status: 200 });
    expect(JSON.stringify(error)).not.toContain('nicht-geheim');
  });

  it('turns an error response into an ApiError with code, status, request ID and wait time', async () => {
    const { api } = setup([apiFailure(429, 'RATE_LIMITED', { retryAfterSeconds: 30 })]);
    const error = await api.auth
      .signIn({ email: 'a@b.example', password: 'x' })
      .catch((e: unknown) => e);
    expect(error).toMatchObject({
      name: 'ApiError',
      code: 'RATE_LIMITED',
      status: 429,
      retryAfterSeconds: 30,
      requestId: 'req-1',
    });
  });

  it('keeps the field problems of VALIDATION_FAILED', async () => {
    const { api } = setup([
      apiFailure(400, 'VALIDATION_FAILED', {
        issues: [{ path: 'newPassword', message: 'too short' }],
      }),
    ]);
    const error = await api.auth.resetPassword('t'.repeat(20), 'kurz').catch((e: unknown) => e);
    expect(error).toMatchObject({ issues: [{ path: 'newPassword', message: 'too short' }] });
  });

  it('keeps the other details of an error, and has none when the server sent none', async () => {
    const { api } = setup([
      apiFailure(422, 'BANK_IMPORT_HEADER_MISMATCH', { expected: ['A', 'B'], found: ['X;Y'] }),
      apiFailure(409, 'CONFLICT'),
    ]);
    const first = await api.session.get().catch((e: unknown) => e);
    expect(first).toMatchObject({ details: { expected: ['A', 'B'], found: ['X;Y'] }, issues: [] });
    const second = await api.session.get().catch((e: unknown) => e);
    expect(second).toMatchObject({ code: 'CONFLICT', details: {} });
  });

  it('falls back to the Retry-After header and to a generic code for a body that is no error', async () => {
    const response = new Response('<html>bad gateway</html>', {
      status: 502,
      headers: { 'Retry-After': '12' },
    });
    const { api } = setup([response]);
    const error = await api.session.get().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'INTERNAL', status: 502, retryAfterSeconds: 12 });
  });

  it('turns a dead connection into a NETWORK_ERROR with status 0', async () => {
    const api = createApi(
      createClient({
        baseUrl: BASE,
        fetch: () => Promise.reject(new TypeError('Failed to fetch')),
      }),
    );
    const error = await api.session.get().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'NETWORK_ERROR', status: 0 });
    expect((error as ApiError).isNetworkError).toBe(true);
  });

  it('sends cookies of the same origin and no authorization header or token', async () => {
    const seen: RequestInit[] = [];
    const api = createApi(
      createClient({
        baseUrl: BASE,
        fetch: (_input, init) => {
          seen.push(init ?? {});
          return Promise.resolve(json(SESSION));
        },
      }),
    );
    await api.session.get();
    expect(seen[0]?.credentials).toBe('same-origin');
    const headers = new Headers(seen[0]?.headers);
    expect([...headers.keys()]).not.toContain('authorization');
  });

  it('sends the setup token only as a header, never in the URL or body', async () => {
    const { api, calls } = setup([json({ next: 'two_factor_setup' }, 201)]);
    await api.setup.run(
      {
        name: 'Jana Petersen',
        email: 'jana@nordlicht-webstudio.example',
        password: 'erfundenes Passwort 123',
        workspaceName: 'Nordlicht Webstudio',
      },
      'setup-token-value',
    );
    const call = calls[0];
    expect(call?.headers.get('X-Setup-Token')).toBe('setup-token-value');
    expect(call?.url).not.toContain('setup-token-value');
    expect(JSON.stringify(call?.body)).not.toContain('setup-token-value');
  });

  it('puts an invitation token into the path only – never into a query string', async () => {
    const { api, calls } = setup([
      json({
        workspaceName: 'Nordlicht Webstudio',
        email: 'a@b.example',
        role: 'readonly',
        accountExists: false,
      }),
    ]);
    await api.invitations.preview('abcDEF123_-token');
    const url = new URL(calls[0]?.url ?? '');
    expect(url.pathname).toBe('/api/v1/invitations/abcDEF123_-token');
    expect(url.search).toBe('');
  });
});

describe('401 handling', () => {
  it('reports UNAUTHENTICATED once to the app and returns the answer unchanged', async () => {
    const onUnauthenticated = vi.fn();
    const { api, calls } = setup([apiFailure(401, 'UNAUTHENTICATED')], { onUnauthenticated });
    const error = await api.session.devices().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    expect(onUnauthenticated).toHaveBeenCalledOnce();
    expect(onUnauthenticated).toHaveBeenCalledWith({
      method: 'GET',
      path: '/api/v1/session/devices',
    });
    expect(calls).toHaveLength(1);
  });

  it('does not treat a wrong password (401 INVALID_CREDENTIALS) as an expired session', async () => {
    const onUnauthenticated = vi.fn();
    const { api } = setup([apiFailure(401, 'INVALID_CREDENTIALS')], { onUnauthenticated });
    await api.auth.signIn({ email: 'a@b.example', password: 'x' }).catch(() => undefined);
    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it('asks for a fresh check on REAUTHENTICATION_REQUIRED and repeats the call exactly once', async () => {
    const requestReauthentication = vi.fn(() => Promise.resolve(true));
    const { api, calls } = setup([apiFailure(401, 'REAUTHENTICATION_REQUIRED'), noContent()], {
      requestReauthentication,
    });
    await api.session.endDevice('0192d8a0-0000-7000-8000-000000000002');
    expect(requestReauthentication).toHaveBeenCalledOnce();
    expect(calls.map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([
      'DELETE /api/v1/session/devices/0192d8a0-0000-7000-8000-000000000002',
      'DELETE /api/v1/session/devices/0192d8a0-0000-7000-8000-000000000002',
    ]);
  });

  it('repeats the body of the original call', async () => {
    const { api, calls } = setup(
      [apiFailure(401, 'REAUTHENTICATION_REQUIRED'), json({ recoveryCodes: ['aaaaa-bbbbb'] })],
      {
        requestReauthentication: () => Promise.resolve(true),
      },
    );
    await api.session.renewRecoveryCodes('erfundenes Passwort 123');
    expect(calls).toHaveLength(2);
    expect(calls[1]?.body).toEqual({ password: 'erfundenes Passwort 123' });
  });

  it('never loops: a second REAUTHENTICATION_REQUIRED is returned as an error', async () => {
    const requestReauthentication = vi.fn(() => Promise.resolve(true));
    const { api, calls } = setup([apiFailure(401, 'REAUTHENTICATION_REQUIRED')], {
      requestReauthentication,
    });
    const error = await api.session.signOutEverywhere().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'REAUTHENTICATION_REQUIRED' });
    expect(calls).toHaveLength(2);
    expect(requestReauthentication).toHaveBeenCalledOnce();
  });

  it('does not repeat the call when the user cancels the check', async () => {
    const { api, calls } = setup([apiFailure(401, 'REAUTHENTICATION_REQUIRED')], {
      requestReauthentication: () => Promise.resolve(false),
    });
    const error = await api.session.signOutEverywhere().catch((e: unknown) => e);
    expect(error).toMatchObject({ code: 'REAUTHENTICATION_REQUIRED' });
    expect(calls).toHaveLength(1);
  });
});
