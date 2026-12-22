// Acceptance of the token management: a token is shown once and stored only as
// a hash; it never gets more than the role of its user; every member manages their own tokens and
// an owner all of them; the routes are for people only – a token can neither list, create nor
// revoke tokens; creating one needs a fresh password check.
import {
  API_TOKEN_PATTERN,
  apiTokenListResponseSchema,
  apiTokenSchema,
  apiTokenScopeErrorDetailsSchema,
  createApiTokenResponseSchema,
  errorResponseSchema,
  MAX_API_TOKENS_PER_USER,
  type CreateApiTokenResponse,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { dumpTables, startApiAccessBed, type ApiAccessBed } from './testing.ts';

let t: ApiAccessBed;

beforeAll(async () => {
  t = await startApiAccessBed();
}, 180_000);

afterAll(async () => {
  await t?.close();
});

const errorOf = async (response: Response) =>
  errorResponseSchema.parse(await response.json()).error;

async function create(
  session: string,
  body: Record<string, unknown> = { name: 'Buchhaltungs-Skript' },
): Promise<CreateApiTokenResponse> {
  const response = await t.call('POST', '/api-access/tokens', { session, body });
  expect(response.status, await response.clone().text()).toBe(201);
  return createApiTokenResponseSchema.parse(await response.json());
}

describe('POST /api-access/tokens', () => {
  it('creates a read-only token for 90 days by default and shows it exactly once', async () => {
    const created = await create(t.sessions.owner);
    expect(created.secret).toMatch(API_TOKEN_PATTERN);
    expect(created.token).toMatchObject({
      name: 'Buchhaltungs-Skript',
      scopes: ['read'],
      status: 'active',
      prefix: created.secret.slice(0, 11),
      lastUsedAt: null,
      revokedAt: null,
      owner: { userId: t.bed.users.owner.id, name: 'Jana Petersen' },
      isOwn: true,
    });
    expect(new Date(created.token.expiresAt).getTime() - t.bed.clock.now().getTime()).toBe(
      90 * 86_400_000,
    );

    // The list never shows it again; the database holds only its hash.
    const list = await t.call('GET', '/api-access/tokens', { session: t.sessions.owner });
    const text = await list.text();
    expect(text).not.toContain(created.secret.slice(11));
    await t.bed.settle();
    expect(await dumpTables(t)).not.toContain(created.secret.slice(11));
  });

  it('works with the token it handed out – and stores scopes in a fixed order', async () => {
    const created = await create(t.sessions.member, {
      name: 'Rechnungs-Assistent',
      scopes: ['finalize', 'read', 'draft'],
      expiresInDays: 365,
    });
    expect(created.token.scopes).toEqual(['read', 'draft', 'finalize']);
    const list = await t.call('GET', '/api-access/tokens', { token: created.secret });
    // Token routes are for people only.
    expect(list.status).toBe(403);
  });

  it('refuses scopes the role does not allow (R: a token never exceeds its user)', async () => {
    const response = await t.call('POST', '/api-access/tokens', {
      session: t.sessions.readonly,
      body: { name: 'Prüfer', scopes: ['read', 'draft', 'bank'] },
    });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('API_TOKEN_SCOPE_NOT_ALLOWED');
    expect(apiTokenScopeErrorDetailsSchema.parse(error.details)).toEqual({
      scopes: ['draft', 'bank'],
    });
    // Reading is fine for a read-only member.
    await create(t.sessions.readonly, { name: 'Prüfer' });
  });

  it('validates name, scopes and lifetime', async () => {
    for (const body of [
      { name: '' },
      { name: 'Zeile\nzwei' },
      { name: 'Skript', scopes: [] },
      { name: 'Skript', scopes: ['read', 'read'] },
      { name: 'Skript', scopes: ['manage'] },
      { name: 'Skript', expiresInDays: 366 },
      { name: 'Skript', expiresInDays: 0 },
    ]) {
      const response = await t.call('POST', '/api-access/tokens', {
        session: t.sessions.owner,
        body,
      });
      expect({ body, status: response.status }).toEqual({ body, status: 400 });
    }
  });

  it('needs a fresh password check, a session and a member', async () => {
    const stale = t.bed.signIn(t.bed.users.owner, {
      authenticatedAt: new Date(t.bed.clock.now().getTime() - 11 * 60_000),
    });
    const response = await t.call('POST', '/api-access/tokens', {
      session: stale,
      body: { name: 'Skript' },
    });
    expect(response.status).toBe(401);
    expect((await errorOf(response)).code).toBe('REAUTHENTICATION_REQUIRED');
    expect((await t.call('POST', '/api-access/tokens', { body: { name: 'Skript' } })).status).toBe(
      401,
    );
  });

  it(`allows at most ${String(MAX_API_TOKENS_PER_USER)} active tokens per person`, async () => {
    const session = t.bed.signIn(t.bed.users.ownerB, { activeWorkspaceId: t.bed.workspaces.b.id });
    for (let i = 0; i < MAX_API_TOKENS_PER_USER; i += 1) {
      await create(session, { name: `Skript ${String(i)}` });
    }
    const response = await t.call('POST', '/api-access/tokens', {
      session,
      body: { name: 'Eins zu viel' },
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('API_TOKEN_LIMIT_REACHED');
  });

  it('records an event and a protocol entry without the token', async () => {
    const created = await create(t.sessions.owner, { name: 'Protokoll-Test', scopes: ['read'] });
    await t.bed.settle();
    const entries = await t.call('GET', `/audit?entityId=${created.token.id}`, {
      session: t.sessions.owner,
    });
    const body = (await entries.json()) as { items: { summary: string; action: string }[] };
    expect(body.items).toEqual([
      expect.objectContaining({
        action: 'api_token.created',
        summary: 'API-Token „Protokoll-Test“ angelegt (Rechte: read)',
      }),
    ]);
  });
});

describe('GET /api-access/tokens', () => {
  it('shows members their own tokens and an owner every token of the workspace', async () => {
    const own = await create(t.sessions.member, { name: 'Nur meiner' });
    const ownerList = apiTokenListResponseSchema.parse(
      await (await t.call('GET', '/api-access/tokens', { session: t.sessions.owner })).json(),
    );
    expect(ownerList.items.find((item) => item.id === own.token.id)).toMatchObject({
      isOwn: false,
      owner: { name: 'Tom Berger' },
    });
    const memberList = apiTokenListResponseSchema.parse(
      await (await t.call('GET', '/api-access/tokens', { session: t.sessions.member })).json(),
    );
    expect(memberList.items.every((item) => item.isOwn)).toBe(true);
    const otherWorkspace = apiTokenListResponseSchema.parse(
      await (await t.call('GET', '/api-access/tokens', { session: t.sessions.ownerB })).json(),
    );
    expect(otherWorkspace.items.some((item) => item.id === own.token.id)).toBe(false);
  });

  it('marks expired tokens', async () => {
    const created = await create(t.sessions.owner, { name: 'Kurzlebig', expiresInDays: 1 });
    const start = t.bed.clock.now();
    t.bed.clock.advance(86_400_000);
    try {
      const list = apiTokenListResponseSchema.parse(
        await (await t.call('GET', '/api-access/tokens', { session: t.sessions.owner })).json(),
      );
      expect(list.items.find((item) => item.id === created.token.id)?.status).toBe('expired');
    } finally {
      t.bed.clock.set(start);
    }
  });

  it('answers 401 without a session', async () => {
    expect((await t.call('GET', '/api-access/tokens')).status).toBe(401);
  });
});

describe('POST /api-access/tokens/:id/revoke', () => {
  it('revokes the own token for good – it no longer signs in', async () => {
    const created = await create(t.sessions.member, { name: 'Wegwerf', scopes: ['read'] });
    const before = await t.call('GET', '/api-access/tokens', { token: created.secret });
    expect(before.status).toBe(403); // valid token, but not on this route
    const response = await t.call('POST', `/api-access/tokens/${created.token.id}/revoke`, {
      session: t.sessions.member,
    });
    expect(response.status).toBe(200);
    expect(apiTokenSchema.parse(await response.json())).toMatchObject({
      status: 'revoked',
      revokedAt: t.bed.clock.now().toISOString(),
    });
    const after = await t.call('GET', '/api-access/tokens', { token: created.secret });
    expect(after.status).toBe(401);

    const again = await t.call('POST', `/api-access/tokens/${created.token.id}/revoke`, {
      session: t.sessions.member,
    });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('API_TOKEN_ALREADY_REVOKED');
  });

  it("lets an owner revoke a member's token, but not a member someone else's", async () => {
    const ownerToken = await create(t.sessions.owner, { name: 'Vom Owner' });
    const memberAttempt = await t.call('POST', `/api-access/tokens/${ownerToken.token.id}/revoke`, {
      session: t.sessions.member,
    });
    expect(memberAttempt.status).toBe(404);

    const memberToken = await create(t.sessions.member, { name: 'Vom Mitglied' });
    const byOwner = await t.call('POST', `/api-access/tokens/${memberToken.token.id}/revoke`, {
      session: t.sessions.owner,
    });
    expect(byOwner.status).toBe(200);
    await t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => {
      const [row] = await ctx.db
        .select({ by: schema.apiTokens.revokedBy })
        .from(schema.apiTokens)
        .where(eq(schema.apiTokens.id, memberToken.token.id));
      expect(row?.by).toBe(t.bed.users.owner.id);
    });
  });

  it('answers 404 for a token of another workspace and 400 for a malformed ID', async () => {
    const created = await create(t.sessions.owner, { name: 'Fremd' });
    expect(
      (
        await t.call('POST', `/api-access/tokens/${created.token.id}/revoke`, {
          session: t.sessions.ownerB,
        })
      ).status,
    ).toBe(404);
    expect(
      (await t.call('POST', '/api-access/tokens/kein-uuid/revoke', { session: t.sessions.owner }))
        .status,
    ).toBe(400);
  });

  it('cannot be called with a token', async () => {
    const created = await create(t.sessions.owner, {
      name: 'Alles',
      scopes: ['read', 'draft', 'finalize', 'send', 'bank'],
    });
    const response = await t.call('POST', `/api-access/tokens/${created.token.id}/revoke`, {
      token: created.secret,
    });
    expect(response.status).toBe(403);
  });
});
