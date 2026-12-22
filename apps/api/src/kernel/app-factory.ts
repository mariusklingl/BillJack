// Composes the HTTP application from the kernel pipeline, the kernel's own routes and the
// modules of the registry. `app.ts` calls this with the real registry, tests with probe modules.
import { getConnInfo } from '@hono/node-server/conninfo';
import { healthResponseSchema, type HealthResponse } from '@billjack/contracts';
import type { Context } from 'hono';
import { createAuthRoutes } from './auth/auth-routes.ts';
import type { Identity } from './auth/identity.ts';
import { createSessionRoutes } from './auth/session-routes.ts';
import { createSetupRoutes } from './auth/setup-routes.ts';
import type { SessionResolver } from './contract.ts';
import { access } from './http/access.ts';
import type { HttpKernel, RateLimitRule } from './http/kernel-binding.ts';
import { createKernelApp } from './http/pipeline.ts';
import { createMemoryRateLimiter, type RateLimiter } from './http/rate-limit.ts';
import { clientAddress, originOf } from './http/security.ts';
import { buildOpenApiDocument } from './auth/tokens/openapi.ts';
import {
  assertAccessDeclared,
  describeRoutes,
  mountModules,
  type DefinedModule,
} from './registry/registry.ts';
import type { KernelRuntime } from './runtime.ts';
import { createInstanceRoutes } from './instance/routes.ts';
import {
  createAuditRoutes,
  createInvitationRoutes,
  createWorkspaceRoutes,
} from './workspaces/routes.ts';

export interface HttpConfig {
  readonly runtime: KernelRuntime;
  readonly sessions: SessionResolver;
  readonly publicUrl: string;
  readonly production: boolean;
  /** Reverse proxies in front of the API (see `clientAddress`). */
  readonly trustProxyHops?: number;
  readonly rateLimiter?: RateLimiter;
  readonly rateLimits?: Partial<HttpKernel['rateLimits']>;
  /** Overrides how the client address is found (tests). */
  readonly clientIp?: (c: Context) => string;
  /** Sign-in, sessions, workspaces, invitations, instance administration (kernel routes). */
  readonly identity: Identity;
}

/** Generous for people, tight for scripts; sign-in and upload get stricter limits of their own. */
export const DEFAULT_RATE_LIMITS: {
  ip: RateLimitRule;
  session: RateLimitRule;
  token: RateLimitRule;
} = {
  ip: { limit: 600, windowSeconds: 60 },
  session: { limit: 600, windowSeconds: 60 },
  token: { limit: 300, windowSeconds: 60 },
};

function socketAddress(c: Context): string | undefined {
  try {
    return getConnInfo(c).remote.address;
  } catch {
    return undefined; // not served by @hono/node-server (in-process requests)
  }
}

const noDispatch = (): Promise<Response> =>
  Promise.reject(new Error('This kernel has no application to dispatch to'));

export function createHttpKernel(
  config: Omit<HttpConfig, 'identity'>,
  dispatch: HttpKernel['dispatch'] = noDispatch,
): HttpKernel {
  const hops = config.trustProxyHops ?? 0;
  return {
    dispatch,
    runtime: config.runtime,
    sessions: config.sessions,
    rateLimiter: config.rateLimiter ?? createMemoryRateLimiter(),
    rateLimits: { ...DEFAULT_RATE_LIMITS, ...config.rateLimits },
    publicOrigin: originOf(config.publicUrl),
    production: config.production,
    clientIp:
      config.clientIp ??
      ((c) => clientAddress(c.req.header('X-Forwarded-For'), socketAddress(c), hops)),
  };
}

/** The API under `/api/v1`: kernel routes plus every module; refuses undeclared routes. */
export function composeApp<const Modules extends readonly DefinedModule[]>(
  config: HttpConfig,
  modules: Modules,
) {
  const { identity } = config;
  // Bound below, once the application is complete: the MCP endpoint dispatches through it.
  const bound: {
    fetch?: (request: Request, env: unknown) => Response | Promise<Response>;
    openApi?: () => Record<string, unknown>;
  } = {};
  const kernel = createHttpKernel(config, async (request, env) => {
    if (!bound.fetch) throw new Error('The application is not composed yet');
    return bound.fetch(request, env);
  });
  const api = createKernelApp(kernel)
    .get('/health', access({ kind: 'public' }), (c) => {
      const body: HealthResponse = healthResponseSchema.parse({ status: 'ok' });
      return c.json(body);
    })
    // Kernel routes; their URL segments are reserved for the kernel (registry.ts).
    .route('/auth', createAuthRoutes(identity))
    .route('/setup', createSetupRoutes(identity))
    .route('/session', createSessionRoutes(identity))
    .route('/invitations', createInvitationRoutes(identity))
    .route('/workspace', createWorkspaceRoutes(identity))
    .route('/audit', createAuditRoutes())
    .route('/instance', createInstanceRoutes(identity))
    // The public API for API tokens, generated from the routes and their schemas (7.2).
    .get('/openapi.json', access({ kind: 'public' }), (c) => {
      if (!bound.openApi) throw new Error('The application is not composed yet');
      return c.json(bound.openApi());
    });
  const app = mountModules(api, modules);
  assertAccessDeclared('API', app);
  bound.fetch = (request, env) => app.fetch(request, env);
  let document: Record<string, unknown> | undefined;
  bound.openApi = () =>
    (document ??= buildOpenApiDocument(describeRoutes(app), kernel.publicOrigin));
  return app;
}
