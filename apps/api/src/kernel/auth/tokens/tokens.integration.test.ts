// Acceptance of the token sign-in in the kernel: a token is good only while it
// is unexpired, unrevoked and its user is an active member; a call needs the route's scope AND the
// permission of the user's role; routes without a token scope, sessions and instance routes refuse
// tokens; a token request never falls back to a session cookie, needs no Origin header, has its
// own rate limit, and its plain text appears nowhere – not in the database, not in the logs.
import { roleAllows, type Permission, type TokenScope } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq, sql } from 'drizzle-orm';
import { Hono, type Context } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { composeApp } from '../../app-factory.ts';
import type { AppEnv } from '../../contract.ts';
import { access } from '../../http/access.ts';
import { defineModule } from '../../registry/registry.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  type Testbed,
  type TestUser,
  type TestWorkspace,
} from '../../testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../testing/test-sessions.ts';
import { forwardAsToken } from './forward.ts';
import { issueApiToken } from './token-format.ts';
import { LAST_USED_RESOLUTION_MS } from './token-resolver.ts';

let bed: Testbed;
let app: ReturnType<typeof buildApp>;

/** A module with one route per scope plus the kinds a token must never reach. */
function gateModule() {
  const whoAmI = (c: Context<AppEnv>) => {
    const ctx = c.get('ctx');
    return {
      actor: ctx.actor,
      workspaceId: ctx.workspaceId,
      can: Object.fromEntries(
        (['read', 'write', 'export_year', 'manage'] as Permission[]).map((p) => [p, ctx.can(p)]),
      ),
    };
  };
  const routes = new Hono<AppEnv>()
    .get('/read', access({ kind: 'workspace', permission: 'read', token: 'read' }), (c) =>
      c.json(whoAmI(c)),
    )
    .post('/draft', access({ kind: 'workspace', permission: 'write', token: 'draft' }), (c) =>
      c.json(whoAmI(c)),
    )
    .post('/finalize', access({ kind: 'workspace', permission: 'write', token: 'finalize' }), (c) =>
      c.json(whoAmI(c)),
    )
    .post('/send', access({ kind: 'workspace', permission: 'write', token: 'send' }), (c) =>
      c.json(whoAmI(c)),
    )
    .post('/bank', access({ kind: 'workspace', permission: 'write', token: 'bank' }), (c) =>
      c.json(whoAmI(c)),
    )
    .get('/no-token', access({ kind: 'workspace', permission: 'read' }), (c) => c.json({}))
    .post(
      '/reauth',
      access({ kind: 'workspace', permission: 'write', reauth: true, token: 'draft' }),
      (c) => c.json({}),
    )
    .get('/session', access({ kind: 'session' }), (c) => c.json({}))
    .get('/instance', access({ kind: 'instance' }), (c) => c.json({}))
    .post('/public', access({ kind: 'public' }), (c) => c.json({ ok: true }))
    .post('/only-token', access({ kind: 'token', scope: 'read' }), async (c) => {
      const principal = c.get('token');
      const inner = await forwardAsToken(c, { method: 'GET', path: '/gate/read' });
      const body: unknown = await inner.json();
      return c.json({ principal, inner: body });
    });
  return defineModule({ name: 'gate', routes });
}

function buildApp(testbed: Testbed) {
  return composeApp(
    {
      runtime: testbed.runtime,
      identity: testbed.identity,
      sessions: testbed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: (c) => c.req.header('x-test-ip') ?? '192.0.2.10',
      rateLimits: { token: { limit: 8, windowSeconds: 60 } },
    },
    [gateModule()],
  );
}

interface TokenOptions {
  readonly user?: TestUser;
  readonly workspace?: TestWorkspace;
  readonly scopes?: readonly TokenScope[];
  readonly expiresInMs?: number;
}

/** Writes a token straight into the table (the module's creation route is tested elsewhere). */
async function createToken(options: TokenOptions = {}): Promise<{ token: string; id: string }> {
  const issued = issueApiToken();
  const id = uuidv7();
  const now = bed.clock.now();
  await bed.inWorkspace(options.workspace ?? bed.workspaces.a, async (ctx) => {
    await ctx.db.insert(schema.apiTokens).values({
      id,
      workspaceId: ctx.workspaceId,
      userId: (options.user ?? bed.users.owner).id,
      name: 'Buchhaltungs-Skript',
      tokenPrefix: issued.prefix,
      tokenHash: issued.hash,
      scopes: [...(options.scopes ?? ['read'])],
      expiresAt: new Date(now.getTime() + (options.expiresInMs ?? 90 * 86_400_000)),
      createdAt: now,
    });
  });
  return { token: issued.token, id };
}

interface CallOptions {
  readonly token?: string;
  readonly authorization?: string;
  readonly session?: string;
  readonly origin?: string;
  readonly ip?: string;
}

function call(method: string, path: string, options: CallOptions = {}): Promise<Response> {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.authorization) headers['Authorization'] = options.authorization;
  if (options.session) headers[TEST_SESSION_HEADER] = options.session;
  if (options.origin) headers['Origin'] = options.origin;
  headers['x-test-ip'] = options.ip ?? `198.51.100.${String(Math.floor(Math.random() * 200))}`;
  return Promise.resolve(app.request(`/api/v1${path}`, { method, headers }));
}

const codeOf = async (response: Response) =>
  ((await response.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
  bed = await startTestbed();
  app = buildApp(bed);
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

describe('a valid token', () => {
  it('acts as api_token in its own workspace; ctx.can needs role and scope', async () => {
    const { token, id } = await createToken({ scopes: ['read'] });
    const response = await call('GET', '/gate/read', { token });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      actor: { kind: 'api_token', userId: bed.users.owner.id, tokenId: id, scopes: ['read'] },
      workspaceId: bed.workspaces.a.id,
      can: { read: true, write: false, export_year: false, manage: false },
    });
  });

  it('needs no Origin header for a state-changing call (no cookie, nothing to forge)', async () => {
    const { token } = await createToken({ scopes: ['draft'] });
    const response = await call('POST', '/gate/draft', { token });
    expect(response.status).toBe(200);
    expect(((await response.json()) as { can: Record<string, boolean> }).can).toEqual({
      read: false,
      write: true,
      export_year: false,
      manage: false,
    });
  });

  it('records "last used" – at most once per minute', async () => {
    const { token, id } = await createToken();
    const lastUsed = async () => {
      const [row] = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
        ctx.db
          .select({ at: schema.apiTokens.lastUsedAt })
          .from(schema.apiTokens)
          .where(eq(schema.apiTokens.id, id)),
      );
      return row?.at ?? null;
    };
    expect(await lastUsed()).toBeNull();
    await call('GET', '/gate/read', { token });
    const first = await lastUsed();
    expect(first?.toISOString()).toBe(bed.clock.now().toISOString());
    bed.clock.advance(LAST_USED_RESOLUTION_MS - 1);
    await call('GET', '/gate/read', { token });
    expect((await lastUsed())?.toISOString()).toBe(first?.toISOString());
    bed.clock.advance(1);
    await call('GET', '/gate/read', { token });
    expect((await lastUsed())?.toISOString()).toBe(bed.clock.now().toISOString());
  });
});

describe('scope boundaries – one test per boundary', () => {
  const routes: Record<TokenScope, string> = {
    read: 'GET /gate/read',
    draft: 'POST /gate/draft',
    finalize: 'POST /gate/finalize',
    send: 'POST /gate/send',
    bank: 'POST /gate/bank',
  };
  for (const [scope, route] of Object.entries(routes) as [TokenScope, string][]) {
    it(`reaches ${route} only with the scope "${scope}"`, async () => {
      const [method = '', path = ''] = route.split(' ');
      const others = (Object.keys(routes) as TokenScope[]).filter((other) => other !== scope);
      const without = await createToken({ scopes: others });
      const refused = await call(method, path, { token: without.token });
      expect(refused.status).toBe(403);
      expect(await codeOf(refused)).toBe('FORBIDDEN');
      const withScope = await createToken({ scopes: [scope] });
      expect((await call(method, path, { token: withScope.token })).status).toBe(200);
    });
  }

  it('never exceeds the role of its user, even with every scope', async () => {
    const all: TokenScope[] = ['read', 'draft', 'finalize', 'send', 'bank'];
    const { token } = await createToken({ user: bed.users.readonly, scopes: all });
    expect(roleAllows('readonly', 'write')).toBe(false);
    expect((await call('GET', '/gate/read', { token })).status).toBe(200);
    for (const path of ['/gate/draft', '/gate/finalize', '/gate/send', '/gate/bank']) {
      const response = await call('POST', path, { token });
      expect({ path, status: response.status }).toEqual({ path, status: 403 });
    }
  });

  it('follows a changed role at once – no restart, no new token', async () => {
    const { token } = await createToken({ user: bed.users.member, scopes: ['draft'] });
    expect((await call('POST', '/gate/draft', { token })).status).toBe(200);
    await bed.runtime.db
      .update(schema.workspaceMembers)
      .set({ role: 'readonly' })
      .where(eq(schema.workspaceMembers.userId, bed.users.member.id));
    try {
      expect((await call('POST', '/gate/draft', { token })).status).toBe(403);
    } finally {
      await bed.runtime.db
        .update(schema.workspaceMembers)
        .set({ role: 'member' })
        .where(eq(schema.workspaceMembers.userId, bed.users.member.id));
    }
  });
});

describe('routes a token never reaches', () => {
  it('refuses workspace routes without a token scope, reauth routes, session and instance routes', async () => {
    const { token } = await createToken({
      scopes: ['read', 'draft', 'finalize', 'send', 'bank'],
    });
    for (const [method, path] of [
      ['GET', '/gate/no-token'],
      ['POST', '/gate/reauth'],
      ['GET', '/gate/session'],
      ['GET', '/gate/instance'],
      ['GET', '/workspace/members'],
      ['GET', '/session'],
    ] as const) {
      const response = await call(method, path, { token });
      expect({ path, status: response.status }).toEqual({ path, status: 403 });
    }
  });

  it('keeps public state-changing routes behind the Origin check', async () => {
    const { token } = await createToken();
    const response = await call('POST', '/gate/public', { token });
    expect(response.status).toBe(403);
    expect(await codeOf(response)).toBe('ORIGIN_REJECTED');
    expect((await call('POST', '/gate/public', { token, origin: PUBLIC_ORIGIN })).status).toBe(200);
  });
});

describe('a token that is not good', () => {
  it('answers 401 for an expired token', async () => {
    const { token } = await createToken({ expiresInMs: 1_000 });
    expect((await call('GET', '/gate/read', { token })).status).toBe(200);
    bed.clock.advance(1_000);
    const response = await call('GET', '/gate/read', { token });
    expect(response.status).toBe(401);
    expect(await codeOf(response)).toBe('UNAUTHENTICATED');
  });

  it('answers 401 for a revoked token', async () => {
    const { token, id } = await createToken();
    await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db
        .update(schema.apiTokens)
        .set({ revokedAt: bed.clock.now(), revokedBy: bed.users.owner.id })
        .where(eq(schema.apiTokens.id, id)),
    );
    expect((await call('GET', '/gate/read', { token })).status).toBe(401);
  });

  it('answers 401 for unknown, malformed and non-bearer credentials', async () => {
    const unknown = issueApiToken().token;
    for (const authorization of [
      `Bearer ${unknown}`,
      'Bearer bj_kurz',
      'Bearer ',
      'Basic dXNlcjpwYXNz',
      `Token ${unknown}`,
    ]) {
      const response = await call('GET', '/gate/read', { authorization });
      expect({ authorization, status: response.status }).toEqual({ authorization, status: 401 });
    }
  });

  it('answers 401 when the user was removed from the workspace, disabled, or the workspace locked', async () => {
    const member = await createToken({ user: bed.users.member });
    await bed.runtime.db
      .delete(schema.workspaceMembers)
      .where(eq(schema.workspaceMembers.userId, bed.users.member.id));
    expect((await call('GET', '/gate/read', { token: member.token })).status).toBe(401);
    await bed.runtime.db
      .insert(schema.workspaceMembers)
      .values({ workspaceId: bed.workspaces.a.id, userId: bed.users.member.id, role: 'member' });
    expect((await call('GET', '/gate/read', { token: member.token })).status).toBe(200);

    await bed.runtime.db
      .update(schema.users)
      .set({ disabledAt: bed.clock.now() })
      .where(eq(schema.users.id, bed.users.member.id));
    expect((await call('GET', '/gate/read', { token: member.token })).status).toBe(401);
    await bed.runtime.db
      .update(schema.users)
      .set({ disabledAt: null })
      .where(eq(schema.users.id, bed.users.member.id));

    const locked = await createToken({ workspace: bed.workspaces.locked });
    expect((await call('GET', '/gate/read', { token: locked.token })).status).toBe(401);
  });

  it('never falls back to the session cookie', async () => {
    const session = bed.signIn(bed.users.owner);
    expect((await call('GET', '/gate/read', { session })).status).toBe(200);
    const response = await call('GET', '/gate/read', {
      session,
      authorization: `Bearer ${issueApiToken().token}`,
    });
    expect(response.status).toBe(401);
  });
});

describe('token-only routes (MCP endpoint)', () => {
  it('refuse sessions and tokens without the scope, and forward calls with the same token', async () => {
    const session = bed.signIn(bed.users.owner);
    expect(
      (await call('POST', '/gate/only-token', { session, origin: PUBLIC_ORIGIN })).status,
    ).toBe(401);
    const draftOnly = await createToken({ scopes: ['draft'] });
    expect((await call('POST', '/gate/only-token', { token: draftOnly.token })).status).toBe(403);

    const { token, id } = await createToken({ scopes: ['read'] });
    const response = await call('POST', '/gate/only-token', { token });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      principal: { tokenId: string; role: string; workspaceId: string };
      inner: { actor: { kind: string; tokenId: string } };
    };
    expect(body.principal).toMatchObject({
      tokenId: id,
      role: 'owner',
      workspaceId: bed.workspaces.a.id,
    });
    expect(body.inner.actor).toMatchObject({ kind: 'api_token', tokenId: id });
  });
});

describe('limits and secrecy', () => {
  it('limits each token on its own (429), independent of the address', async () => {
    const { token } = await createToken();
    const other = await createToken();
    for (let i = 0; i < 8; i += 1) {
      expect((await call('GET', '/gate/read', { token })).status).toBe(200);
    }
    const limited = await call('GET', '/gate/read', { token });
    expect(limited.status).toBe(429);
    expect(await codeOf(limited)).toBe('RATE_LIMITED');
    expect((await call('GET', '/gate/read', { token: other.token })).status).toBe(200);
  });

  it('keeps CORS closed: a preflight gets no Access-Control-Allow-* header', async () => {
    const response = await app.request('/api/v1/gate/read', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://fremd.billjack.example',
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization',
      },
    });
    for (const [name] of response.headers)
      expect(name.toLowerCase()).not.toMatch(/^access-control/);
  });

  it('stores no plain token in the database and logs none', async () => {
    const { token } = await createToken({ scopes: ['read', 'draft'] });
    await call('GET', '/gate/read', { token });
    await call('POST', '/gate/draft', { token });
    await call('GET', '/gate/no-token', { token });
    const dump = await bed.inWorkspace(bed.workspaces.a, (ctx) =>
      ctx.db.execute<{ dump: string; rows: number }>(
        sql`select coalesce(string_agg(t::text, ' '), '') as dump, count(*)::int as rows
            from api_tokens t`,
      ),
    );
    const secretPart = token.slice(12);
    expect(dump.rows[0]?.rows).toBeGreaterThan(0);
    expect(dump.rows[0]?.dump).not.toContain(secretPart);
    expect(bed.logLines.join('\n')).not.toContain(secretPart);
  });
});
