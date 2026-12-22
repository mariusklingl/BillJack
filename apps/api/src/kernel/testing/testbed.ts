// Test harness for the kernel: a real PostgreSQL (Testcontainers), a real job queue, a temporary
// file storage, the probe module and invented workspaces and users. No mocks for database or
// jobs (docs/conventions.md §Tests).
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import type { WorkspaceRole } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { startTestDatabase, type TestDatabase } from '@billjack/db/testing';
import { composeApp } from '../app-factory.ts';
import { createIdentity, type Identity, type IdentitySettings } from '../auth/identity.ts';
import type { BreachFetch } from '../auth/passwords.ts';
import { allJobs, createHandlerIndex, createRuntime, kernelJobs } from '../bootstrap.ts';
import { clockFor, testNow, type TestNow } from '../clock.ts';
import type { Ctx, ResolvedSession } from '../contract.ts';
import { runInWorkspace } from '../ctx/unit-of-work.ts';
import { dispatchPendingEvents } from '../events/dispatcher.ts';
import type { HandlerIndex } from '../events/handlers.ts';
import type { RateLimitRule } from '../http/kernel-binding.ts';
import { createPgBossQueue, type JobQueue } from '../jobs/queue.ts';
import { startJobWorkers, type AnyJob, type JobSettings } from '../jobs/runner.ts';
import { createLogger, type Logger } from '../logger.ts';
import { createMemoryMailer, type MemoryMailer } from '../mailer/mailer.ts';
import type { KernelRuntime } from '../runtime.ts';
import { createProbeModule } from './probe-module.ts';
import { createTestSessions, TEST_SESSION_HEADER, type TestSessions } from './test-sessions.ts';

export const PUBLIC_URL = 'https://billjack.example';
export const PUBLIC_ORIGIN = 'https://billjack.example';

/** Retries without waiting, so tests see the outcome of every attempt at once. */
export const TEST_JOB_SETTINGS: JobSettings = {
  jobs: { retryLimit: 2, retryDelaySeconds: 0, retryBackoff: false },
  eventDelivery: { retryLimit: 2, retryDelaySeconds: 0, retryBackoff: false },
};

export interface TestUser {
  readonly id: string;
  readonly name: string;
}

export interface TestWorkspace {
  readonly id: string;
  readonly name: string;
}

export interface RequestOptions {
  readonly method?: string;
  /** Token from `signIn`. */
  readonly session?: string;
  readonly body?: unknown;
  readonly headers?: Record<string, string>;
  /** Defaults to the public origin for state-changing methods. */
  readonly origin?: string | null;
  readonly ip?: string;
}

export interface Testbed {
  readonly database: TestDatabase;
  readonly runtime: KernelRuntime;
  readonly queue: JobQueue;
  readonly handlers: HandlerIndex;
  readonly jobs: readonly AnyJob[];
  readonly sessions: TestSessions;
  /** The kernel's identity part (better-auth, resolver, throttle) of this testbed. */
  readonly identity: Identity;
  /** System mails the worker would have sent (after `settle()`). */
  readonly mailer: MemoryMailer;
  readonly clock: TestNow;
  readonly logLines: string[];
  /** Root folder of the temporary file storage. */
  readonly storageRoot: string;
  readonly app: ReturnType<
    typeof composeApp<readonly [ReturnType<typeof createProbeModule>['module']]>
  >;
  readonly probe: ReturnType<typeof createProbeModule>;
  readonly workspaces: {
    readonly a: TestWorkspace;
    readonly b: TestWorkspace;
    readonly locked: TestWorkspace;
  };
  readonly users: {
    readonly owner: TestUser;
    readonly member: TestUser;
    readonly readonly: TestUser;
    readonly ownerB: TestUser;
    readonly admin: TestUser;
  };
  /** Signs a user in; by default with workspace A active and the second factor verified. */
  signIn(user: TestUser, overrides?: Partial<ResolvedSession>): string;
  request(path: string, options?: RequestOptions): Promise<Response>;
  /** A unit of work as a job would get it, for calling services directly. */
  inWorkspace<T>(
    workspace: TestWorkspace,
    fn: (ctx: Ctx) => Promise<T>,
    role?: WorkspaceRole,
  ): Promise<T>;
  /** Dispatches events and runs ready jobs until nothing is left. */
  settle(): Promise<void>;
  close(): Promise<void>;
}

export interface TestbedOptions {
  readonly rateLimits?: { ip?: RateLimitRule; session?: RateLimitRule };
  readonly logger?: Logger;
  /**
   * `test` (default): sessions are handed out by `signIn` and sent in a header.
   * `auth`: the real better-auth resolver – sessions come from signing in with cookies.
   */
  readonly sessions?: 'test' | 'auth';
  readonly identity?: Partial<IdentitySettings>;
  readonly breachFetch?: BreachFetch;
  /** false: start with an empty instance (no users, no workspaces) – for the first-start setup. */
  readonly seedIdentities?: boolean;
  /** false: the instance has no mail server (default: it has one, the memory mailer). */
  readonly mailConfigured?: boolean;
}

export const TEST_SECRET_KEY = randomBytes(32);
/** Invented values that exist only inside a testbed. */
export const TEST_AUTH_SECRET = randomBytes(32).toString('base64url');
export const TEST_SETUP_TOKEN = randomBytes(24).toString('base64url');

export async function startTestbed(options: TestbedOptions = {}): Promise<Testbed> {
  const database = await startTestDatabase();
  const logLines: string[] = [];
  const logger =
    options.logger ??
    createLogger({
      level: 'debug',
      sink: (line) => logLines.push(line),
      secrets: [TEST_SECRET_KEY.toString('base64'), TEST_AUTH_SECRET, TEST_SETUP_TOKEN],
    });
  const clock = testNow('2027-03-05T09:30:00.000Z');
  const queue = createPgBossQueue({
    connectionString: database.appUrl,
    logger,
    instanceName: 'test',
    maintenance: false,
    // Tests run jobs explicitly with `settle()`; workers only poll rarely in the background.
    pollingIntervalSeconds: 3_600,
  });
  await queue.start();
  const storageRoot = await mkdtemp(path.join(tmpdir(), 'billjack-files-'));
  const mailer = createMemoryMailer();
  const { runtime, database: handle } = createRuntime({
    databaseUrl: database.appUrl,
    fileStorageRoot: storageRoot,
    masterKeys: new Map([[1, TEST_SECRET_KEY]]),
    logger,
    jobs: queue,
    now: clock.now,
    systemMail: { mailer, configured: options.mailConfigured !== false, publicUrl: PUBLIC_URL },
  });

  const settings: IdentitySettings = {
    secret: TEST_AUTH_SECRET,
    publicUrl: PUBLIC_URL,
    production: false,
    sessionIdleMs: 12 * 60 * 60 * 1000,
    sessionMaxAgeMs: 14 * 24 * 60 * 60 * 1000,
    setupToken: TEST_SETUP_TOKEN,
    breachCheck: false,
    ...options.identity,
  };
  const identity = createIdentity(
    runtime,
    settings,
    options.breachFetch ? { breachFetch: options.breachFetch } : {},
  );

  const probe = createProbeModule();
  const modules = [probe.module] as const;
  const handlers = createHandlerIndex(modules);
  const jobs = allJobs(modules, kernelJobs({ runtime, mailer, settings }));
  await startJobWorkers(runtime, queue, jobs, handlers, TEST_JOB_SETTINGS);

  const sessions = createTestSessions(clock.now);
  const app = composeApp(
    {
      runtime,
      identity,
      sessions: options.sessions === 'auth' ? identity.sessions : sessions,
      publicUrl: PUBLIC_URL,
      production: false,
      clientIp: (c) => c.req.header('x-test-ip') ?? '192.0.2.10',
      ...(options.rateLimits ? { rateLimits: options.rateLimits } : {}),
    },
    modules,
  );

  // Invented identities (packages/db/fixtures): identity tables have no row-level security.
  const workspaces = {
    a: { id: uuidv7(), name: 'Nordlicht Webstudio' },
    b: { id: uuidv7(), name: 'Petersen Ferienwohnung' },
    locked: { id: uuidv7(), name: 'Gesperrte Werkstatt' },
  };
  const users = {
    owner: { id: uuidv7(), name: 'Jana Petersen' },
    member: { id: uuidv7(), name: 'Tom Berger' },
    readonly: { id: uuidv7(), name: 'Ines Wolf' },
    ownerB: { id: uuidv7(), name: 'Hauke Petersen' },
    admin: { id: uuidv7(), name: 'Instanz Verwaltung' },
  };
  const db = runtime.db;
  if (options.seedIdentities !== false) await seedIdentities();
  async function seedIdentities(): Promise<void> {
    await db
      .insert(schema.workspaces)
      .values([
        workspaces.a,
        workspaces.b,
        { ...workspaces.locked, disabledAt: new Date('2027-01-01T00:00:00Z') },
      ]);
    await db.insert(schema.users).values(
      Object.entries(users).map(([key, user]) => ({
        ...user,
        email: `${key.toLowerCase()}@billjack.example`,
        isInstanceAdmin: key === 'admin',
      })),
    );
    await db.insert(schema.workspaceMembers).values([
      { workspaceId: workspaces.a.id, userId: users.owner.id, role: 'owner' },
      { workspaceId: workspaces.a.id, userId: users.member.id, role: 'member' },
      { workspaceId: workspaces.a.id, userId: users.readonly.id, role: 'readonly' },
      { workspaceId: workspaces.b.id, userId: users.ownerB.id, role: 'owner' },
      { workspaceId: workspaces.locked.id, userId: users.owner.id, role: 'owner' },
    ]);
  }

  const settle = async (): Promise<void> => {
    for (let round = 0; round < 50; round += 1) {
      const dispatched = await dispatchPendingEvents(runtime, handlers);
      const processed = await queue.drain();
      if (dispatched === 0 && processed === 0) return;
    }
    throw new Error('settle(): events or jobs keep coming');
  };

  return {
    database,
    runtime,
    queue,
    handlers,
    jobs,
    sessions,
    identity,
    mailer,
    clock,
    logLines,
    storageRoot,
    app,
    probe,
    workspaces,
    users,
    signIn: (user, overrides = {}) =>
      sessions.signIn({
        userId: user.id,
        activeWorkspaceId: workspaces.a.id,
        isInstanceAdmin: user.id === users.admin.id,
        ...overrides,
      }),
    request: (requestPath, requestOptions = {}) => {
      const method = requestOptions.method ?? 'GET';
      const headers: Record<string, string> = { ...requestOptions.headers };
      if (requestOptions.session) headers[TEST_SESSION_HEADER] = requestOptions.session;
      if (requestOptions.ip) headers['x-test-ip'] = requestOptions.ip;
      const origin =
        requestOptions.origin === undefined
          ? method === 'GET' || method === 'HEAD'
            ? null
            : PUBLIC_ORIGIN
          : requestOptions.origin;
      if (origin !== null) headers['Origin'] = origin;
      let body: string | undefined;
      if (requestOptions.body !== undefined && method !== 'GET' && method !== 'HEAD') {
        body = JSON.stringify(requestOptions.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(requestPath, { method, headers, ...(body === undefined ? {} : { body }) }),
      );
    },
    inWorkspace: (workspace, fn, role = 'owner') =>
      runInWorkspace(
        runtime,
        {
          workspaceId: workspace.id,
          actor: { kind: 'job', name: 'test.direct' },
          role,
          requestId: `test:${uuidv7()}`,
          clock: clockFor('Europe/Berlin', clock.now),
        },
        fn,
      ),
    settle,
    close: async () => {
      await queue.stop();
      await handle.close();
      await database.stop();
      await rm(storageRoot, { recursive: true, force: true });
    },
  };
}
