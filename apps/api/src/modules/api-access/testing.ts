// Test harness of the api-access module: the kernel's testbed (real PostgreSQL, real job queue)
// with the api-access module mounted, a switchable target policy, invented host names resolved
// without DNS, and a webhook receiver on 127.0.0.1 that records what arrives. Used by
// `*.integration.test.ts` only.
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { schema } from '@billjack/db';
import { composeApp } from '../../kernel/app-factory.ts';
import type { Lookup } from '../../kernel/index.ts';
import { startJobWorkers } from '../../kernel/jobs/runner.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
  type TestUser,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { createDeps, type ApiAccessDeps } from './deps.ts';
import { createApiAccessModule } from './module.ts';
import type { WebhookPolicy } from './outbound.ts';

/** Host names the tests resolve without DNS. */
export const TEST_HOSTS: Record<string, string[]> = {
  'hooks.billjack.example': ['203.0.114.20'],
  'intern.billjack.example': ['10.0.0.7'],
  'gemischt.billjack.example': ['203.0.114.21', '192.168.1.4'],
  'metadata.billjack.example': ['169.254.169.254'],
};

export interface MutablePolicy extends WebhookPolicy {
  allowPrivateHosts: boolean;
}

export interface CallOptions {
  readonly session?: string | null;
  readonly token?: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
}

export interface ReceivedRequest {
  readonly method: string;
  readonly path: string;
  readonly headers: IncomingHttpHeaders;
  readonly body: string;
}

/** A receiver on 127.0.0.1: answers with `respond` and records every request. */
export interface Receiver {
  readonly url: string;
  readonly received: ReceivedRequest[];
  respond: { status: number; headers?: Record<string, string> };
  close(): Promise<void>;
}

export async function startReceiver(): Promise<Receiver> {
  const received: ReceivedRequest[] = [];
  const state: Pick<Receiver, 'respond'> = { respond: { status: 204 } };
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      received.push({
        method: request.method ?? '',
        path: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
      response.writeHead(state.respond.status, state.respond.headers ?? {});
      response.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${String(port)}/eingang`,
    received,
    get respond() {
      return state.respond;
    },
    set respond(value) {
      state.respond = value;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

export interface ApiAccessBed {
  readonly bed: Testbed;
  readonly policy: MutablePolicy;
  readonly deps: ApiAccessDeps;
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1`, e.g. `/api-access/tokens`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  close(): Promise<void>;
}

export async function startApiAccessBed(): Promise<ApiAccessBed> {
  const bed = await startTestbed();
  const policy: MutablePolicy = { allowPrivateHosts: false };
  const lookup: Lookup = (host) => {
    const fixed = TEST_HOSTS[host];
    return fixed ? Promise.resolve(fixed) : Promise.reject(new Error('not found'));
  };
  const deps = createDeps(policy, lookup, { timeoutMs: 3_000, maxResponseBytes: 4_096 });
  const module = createApiAccessModule(deps);
  await startJobWorkers(bed.runtime, bed.queue, module.jobs ?? [], bed.handlers, TEST_JOB_SETTINGS);
  const app = composeApp(
    {
      runtime: bed.runtime,
      identity: bed.identity,
      sessions: bed.sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: () => '192.0.2.10',
      rateLimits: {
        ip: { limit: 100_000, windowSeconds: 60 },
        session: { limit: 100_000, windowSeconds: 60 },
        token: { limit: 100_000, windowSeconds: 60 },
      },
    },
    [module],
  );
  const sessionFor = (user: TestUser, workspaceId = bed.workspaces.a.id): string =>
    bed.signIn(user, { activeWorkspaceId: workspaceId });
  return {
    bed,
    policy,
    deps,
    sessions: {
      owner: sessionFor(bed.users.owner),
      member: sessionFor(bed.users.member),
      readonly: sessionFor(bed.users.readonly),
      ownerB: sessionFor(bed.users.ownerB, bed.workspaces.b.id),
    },
    call: (method, path, options = {}) => {
      const headers: Record<string, string> = { ...options.headers };
      if (options.session) headers[TEST_SESSION_HEADER] = options.session;
      if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
      if (method !== 'GET' && !options.token) headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | undefined;
      if (options.body !== undefined && method !== 'GET') {
        body = JSON.stringify(options.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1${path}`, { method, headers, ...(body === undefined ? {} : { body }) }),
      );
    },
    close: async () => {
      await bed.close();
    },
  };
}

/** All rows of the module's tables as text, for "the secret is stored nowhere" checks. */
export async function dumpTables(t: ApiAccessBed): Promise<string> {
  return t.bed.inWorkspace(t.bed.workspaces.a, async (ctx) => {
    const tokens = await ctx.db.select().from(schema.apiTokens);
    const hooks = await ctx.db.select().from(schema.webhooks);
    const deliveries = await ctx.db.select().from(schema.webhookDeliveries);
    const events = await ctx.db.select().from(schema.outboxEvents);
    const audit = await ctx.db.select().from(schema.auditLog);
    return JSON.stringify({ tokens, hooks, deliveries, events, audit });
  });
}
