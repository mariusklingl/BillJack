// Acceptance: "default: forbidden" and the access rules (docs/security.md §4), generated
// from `listRoutes` over every route of the app including the probe module.
import { PERMISSIONS, roleAllows, WORKSPACE_ROLES, type WorkspaceRole } from '@billjack/contracts';
import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppEnv } from '../contract.ts';
import { createHttpKernel } from '../app-factory.ts';
import { defineModule, listRoutes, mountModules } from '../registry/registry.ts';
import { startTestbed, type Testbed, type TestUser } from '../testing/testbed.ts';
import { access, REAUTH_MAX_AGE_MS } from './access.ts';
import { createKernelApp } from './pipeline.ts';

let bed: Testbed;

beforeAll(async () => {
  bed = await startTestbed();
}, 180_000);

afterAll(async () => {
  await bed?.close();
});

/** A concrete path for a route pattern: parameters become a random UUID. */
const concrete = (pattern: string): string =>
  pattern
    .replace(/:[A-Za-z0-9_]+(\{[^}]*\})?/g, '0190f1b2-3c4d-7e5f-8a9b-0c1d2e3f4a5b')
    .replace(/\*$/, 'x');

const errorCode = async (response: Response): Promise<string> =>
  ((await response.json()) as { error: { code: string } }).error.code;

describe('generated from listRoutes', () => {
  it('finds the routes of kernel and probe module with their declarations', () => {
    const routes = listRoutes(bed.app);
    expect(routes).toContainEqual({
      method: 'GET',
      path: '/api/v1/health',
      access: { kind: 'public' },
    });
    expect(
      routes.filter((route) => route.path.startsWith('/api/v1/probe/')).length,
    ).toBeGreaterThan(10);
  });

  it('has exactly these public routes – each new one must be added here on purpose', () => {
    const publicRoutes = listRoutes(bed.app)
      .filter((route) => route.access.kind === 'public')
      .map((route) => `${route.method} ${route.path}`)
      .sort();
    expect(publicRoutes).toEqual(
      [
        'GET /api/v1/health',
        'GET /api/v1/invitations/:token',
        // The OpenAPI document of the public API (7.2): describes routes, holds no data.
        'GET /api/v1/openapi.json',
        'GET /api/v1/setup',
        'POST /api/v1/auth/password/forgot',
        'POST /api/v1/auth/password/reset',
        'POST /api/v1/auth/sign-in',
        'POST /api/v1/auth/sign-in/recovery-code',
        'POST /api/v1/auth/sign-in/two-factor',
        'POST /api/v1/auth/sign-out',
        'POST /api/v1/auth/two-factor/confirm',
        'POST /api/v1/auth/two-factor/setup',
        'POST /api/v1/invitations/:token/accept',
        'POST /api/v1/setup',
        // Probe module of the testbed (not part of the real app).
        ...listRoutes(bed.app)
          .filter(
            (route) => route.access.kind === 'public' && route.path.startsWith('/api/v1/probe/'),
          )
          .map((route) => `${route.method} ${route.path}`),
      ].sort(),
    );
  });

  it('declares every kernel route of 0.2b with the intended access', () => {
    const routes = listRoutes(bed.app);
    const find = (method: string, path: string) =>
      routes.find((route) => route.method === method && route.path === path)?.access;
    expect(find('GET', '/api/v1/session')).toEqual({ kind: 'session' });
    expect(find('GET', '/api/v1/workspace/members')).toMatchObject({
      kind: 'workspace',
      permission: 'manage',
    });
    // The answer carries the invitation link: shown once, never stored for an Idempotency-Key.
    expect(find('POST', '/api/v1/workspace/invitations')).toEqual({
      kind: 'workspace',
      permission: 'manage',
      reauth: true,
      secretResponse: true,
    });
    for (const [method, path] of [
      ['DELETE', '/api/v1/workspace/invitations/:id'],
      ['PATCH', '/api/v1/workspace/members/:userId'],
      ['DELETE', '/api/v1/workspace/members/:userId'],
    ] as const) {
      expect(find(method, path)).toEqual({ kind: 'workspace', permission: 'manage', reauth: true });
    }
    expect(find('GET', '/api/v1/audit')).toMatchObject({ kind: 'workspace', permission: 'read' });
    expect(find('POST', '/api/v1/audit/verify')).toMatchObject({
      kind: 'workspace',
      permission: 'manage',
    });
    expect(find('GET', '/api/v1/instance')).toEqual({ kind: 'instance' });
    expect(find('POST', '/api/v1/instance/workspaces')).toEqual({ kind: 'instance', reauth: true });
  });

  it('answers every non-public route with 401 without a session', async () => {
    const routes = listRoutes(bed.app).filter((route) => route.access.kind !== 'public');
    expect(routes.length).toBeGreaterThan(0);
    for (const route of routes) {
      const response = await bed.request(concrete(route.path), { method: route.method, body: {} });
      expect({ route: `${route.method} ${route.path}`, status: response.status }).toEqual({
        route: `${route.method} ${route.path}`,
        status: 401,
      });
      expect(await errorCode(response)).toBe('UNAUTHENTICATED');
    }
  });

  it('answers every workspace route with 403 for a role that lacks the permission', async () => {
    const userOf: Record<WorkspaceRole, TestUser> = {
      owner: bed.users.owner,
      member: bed.users.member,
      readonly: bed.users.readonly,
    };
    let checked = 0;
    for (const route of listRoutes(bed.app)) {
      if (route.access.kind !== 'workspace') continue;
      const permission = route.access.permission;
      for (const role of WORKSPACE_ROLES.filter((r) => !roleAllows(r, permission))) {
        const session = bed.signIn(userOf[role]);
        const response = await bed.request(concrete(route.path), {
          method: route.method,
          session,
          body: {},
        });
        expect({ route: `${route.method} ${route.path}`, role, status: response.status }).toEqual({
          route: `${route.method} ${route.path}`,
          role,
          status: 403,
        });
        checked += 1;
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(PERMISSIONS).toContain('manage');
  });
});

describe('default: forbidden', () => {
  const kernelApp = () =>
    createKernelApp(
      createHttpKernel({
        runtime: bed.runtime,
        sessions: bed.sessions,
        publicUrl: 'https://billjack.example',
        production: false,
      }),
    );

  it('refuses to mount a module route without access()', () => {
    const routes = new Hono<AppEnv>()
      .get('/ok', access({ kind: 'session' }), (c) => c.json({}))
      .get('/open', (c) => c.json({}));
    const module = defineModule({ name: 'leaky', routes });
    expect(() => mountModules(kernelApp(), [module])).toThrow(/GET \/open/);
  });

  it('refuses access() that is not the first handler, or declared twice', () => {
    const late = new Hono<AppEnv>().get(
      '/late',
      async (_c, next) => next(),
      access({ kind: 'session' }),
      (c) => c.json({}),
    );
    expect(() => mountModules(kernelApp(), [defineModule({ name: 'late', routes: late })])).toThrow(
      /GET \/late/,
    );
    const twice = new Hono<AppEnv>().get(
      '/twice',
      access({ kind: 'session' }),
      access({ kind: 'public' }),
      (c) => c.json({}),
    );
    expect(() =>
      mountModules(kernelApp(), [defineModule({ name: 'twice', routes: twice })]),
    ).toThrow(/GET \/twice/);
  });

  it('refuses module-wide middleware without a declaration', () => {
    const routes = new Hono<AppEnv>()
      .use('*', async (_c, next) => next())
      .get('/x', access({ kind: 'session' }), (c) => c.json({}));
    expect(() => mountModules(kernelApp(), [defineModule({ name: 'wide', routes })])).toThrow(
      /ALL \/\*/,
    );
  });

  it('refuses reserved and duplicate module names', () => {
    expect(() => defineModule({ name: 'session' })).toThrow(/reserved/);
    expect(() => defineModule({ name: 'Bad Name' })).toThrow(/Invalid module name/);
    const a = defineModule({ name: 'twin' });
    expect(() => mountModules(kernelApp(), [a, a])).toThrow(/registered twice/);
  });
});

describe('access rules', () => {
  it('treats a session without verified second factor like no session', async () => {
    const session = bed.signIn(bed.users.owner, { twoFactorVerified: false });
    const response = await bed.request('/api/v1/probe/me', { session });
    expect(response.status).toBe(401);
    expect(await errorCode(response)).toBe('UNAUTHENTICATED');
  });

  it('lets a session route through without a workspace', async () => {
    const session = bed.signIn(bed.users.owner, { activeWorkspaceId: undefined });
    const response = await bed.request('/api/v1/probe/me', { session });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ userId: bed.users.owner.id });
  });

  it('answers 403 without an active workspace, without membership and for a locked workspace', async () => {
    const cases = [
      bed.signIn(bed.users.owner, { activeWorkspaceId: undefined }),
      bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.a.id }),
      bed.signIn(bed.users.owner, { activeWorkspaceId: bed.workspaces.locked.id }),
      bed.signIn(bed.users.owner, { activeWorkspaceId: 'not-a-uuid' }),
    ];
    for (const session of cases) {
      const response = await bed.request('/api/v1/probe/sequences', { session });
      expect(response.status).toBe(403);
      expect(await errorCode(response)).toBe('FORBIDDEN');
    }
  });

  it('takes the workspace only from the session, never from the request', async () => {
    const session = bed.signIn(bed.users.ownerB, { activeWorkspaceId: bed.workspaces.b.id });
    const response = await bed.request('/api/v1/probe/sequences', {
      session,
      headers: {
        'X-Workspace-Id': bed.workspaces.a.id,
        Cookie: `workspace=${bed.workspaces.a.id}`,
      },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { workspaces: string[] };
    expect(body.workspaces.every((id) => id === bed.workspaces.b.id)).toBe(true);
  });

  it('requires a fresh check for reauth routes (10 minutes)', async () => {
    const now = bed.clock.now().getTime();
    const stale = bed.signIn(bed.users.owner, {
      authenticatedAt: new Date(now - REAUTH_MAX_AGE_MS - 1_000),
    });
    const fresh = bed.signIn(bed.users.owner, { authenticatedAt: new Date(now - 60_000) });

    const denied = await bed.request('/api/v1/probe/secure', { method: 'POST', session: stale });
    expect(denied.status).toBe(401);
    expect(await errorCode(denied)).toBe('REAUTHENTICATION_REQUIRED');
    const allowed = await bed.request('/api/v1/probe/secure', { method: 'POST', session: fresh });
    expect(allowed.status).toBe(200);
  });

  it('hides instance routes from everyone but instance admins (404)', async () => {
    const owner = bed.signIn(bed.users.owner);
    const denied = await bed.request('/api/v1/probe/admin', { session: owner });
    expect(denied.status).toBe(404);
    expect(await errorCode(denied)).toBe('NOT_FOUND');

    const admin = bed.signIn(bed.users.admin, { activeWorkspaceId: undefined });
    expect((await bed.request('/api/v1/probe/admin', { session: admin })).status).toBe(200);

    const staleAdmin = bed.signIn(bed.users.admin, {
      authenticatedAt: new Date(bed.clock.now().getTime() - REAUTH_MAX_AGE_MS - 1),
    });
    const reauth = await bed.request('/api/v1/probe/admin/danger', {
      method: 'POST',
      session: staleAdmin,
    });
    expect(reauth.status).toBe(401);
    expect(await errorCode(reauth)).toBe('REAUTHENTICATION_REQUIRED');
  });

  it('lets each role do what it may', async () => {
    const readonly = bed.signIn(bed.users.readonly);
    expect((await bed.request('/api/v1/probe/sequences', { session: readonly })).status).toBe(200);
    expect((await bed.request('/api/v1/probe/export', { session: readonly })).status).toBe(200);
    const member = bed.signIn(bed.users.member);
    const created = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session: member,
      body: { name: 'Erster Eintrag' },
    });
    expect(created.status).toBe(201);
  });

  it('validates input only after access was granted', async () => {
    const anonymous = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      body: { name: '' },
    });
    expect(anonymous.status).toBe(401);
    const session = bed.signIn(bed.users.owner);
    const invalid = await bed.request('/api/v1/probe/items', {
      method: 'POST',
      session,
      body: { name: '' },
    });
    expect(invalid.status).toBe(400);
    const body = (await invalid.json()) as {
      error: { code: string; details: { issues: { path: string }[] } };
    };
    expect(body.error.code).toBe('VALIDATION_FAILED');
    expect(body.error.details.issues[0]?.path).toBe('name');
  });
});
