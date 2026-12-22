// Test harness of the digest module: the kernel's testbed (real PostgreSQL, real job queue, the
// memory mailer) with this module mounted on worklist sources a test controls. Everything is
// invented. Used by `*.integration.test.ts` only.
import { DEFAULT_DIGEST_SETTINGS, type DigestRunStatus, type WorkItem } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { composeApp } from '../../kernel/app-factory.ts';
import { defineWorkItems, type Ctx, type WorkItemSource } from '../../kernel/index.ts';
import { startJobWorkers } from '../../kernel/jobs/runner.ts';
import {
  PUBLIC_ORIGIN,
  PUBLIC_URL,
  startTestbed,
  TEST_JOB_SETTINGS,
  type Testbed,
  type TestbedOptions,
  type TestUser,
  type TestWorkspace,
} from '../../kernel/testing/testbed.ts';
import { TEST_SESSION_HEADER } from '../../kernel/testing/test-sessions.ts';
import { createDigestModule } from './module.ts';

export interface CallOptions {
  readonly session?: string | null;
  readonly body?: unknown;
}

/** What the probe sources answer; a test changes the lists. */
export interface Feed {
  /** Everybody with the permission `read` sees these. */
  items: WorkItem[];
  /** Only people with the permission `write` see these. */
  writerItems: WorkItem[];
}

export interface DigestBed {
  readonly bed: Testbed;
  readonly feed: Feed;
  readonly module: ReturnType<typeof createDigestModule>;
  /** The worklist sources the module reads: two probe sources and its own. */
  readonly sources: readonly WorkItemSource[];
  readonly sessions: {
    readonly owner: string;
    readonly member: string;
    readonly readonly: string;
    readonly ownerB: string;
  };
  /** `path` below `/api/v1/digest`. */
  call(method: string, path: string, options?: CallOptions): Promise<Response>;
  /** Sets the clock to 05:00 UTC (06:00 in Berlin in winter) of a day: when the plan runs. */
  setDay(day: string): void;
  /** What the cron job does on `day`: plans for the workspace, then runs every queued job. */
  runPlan(day: string, workspace?: TestWorkspace): Promise<void>;
  /** Queues the send job of one person and period by hand and runs it. */
  runSend(userId: string, period: string, workspace?: TestWorkspace): Promise<void>;
  inA<T>(fn: (ctx: Ctx) => Promise<T>, workspace?: TestWorkspace): Promise<T>;
}

export const item = (key: string, extra: Partial<WorkItem> = {}): WorkItem => ({
  key,
  kind: 'invoice_overdue',
  severity: 'warning',
  title: `Rechnung RE-${key} ist überfällig`,
  detail: 'Holzwerk GmbH · 1.234,56 € offen',
  href: `/invoices/${key}`,
  ...extra,
});

export async function startDigestBed(options: TestbedOptions = {}): Promise<DigestBed> {
  const bed = await startTestbed(options);
  const feed: Feed = { items: [], writerItems: [] };
  const module = createDigestModule(() => sources);
  const sources: readonly WorkItemSource[] = [
    defineWorkItems({
      key: 'probe.items',
      label: 'Probe Einträge',
      load: () => Promise.resolve(feed.items),
    }),
    defineWorkItems({
      key: 'probe.writers',
      label: 'Probe nur Schreiben',
      permission: 'write',
      load: () => Promise.resolve(feed.writerItems),
    }),
    ...(module.workItems ?? []),
  ];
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
      },
    },
    [module],
  );
  const sessionFor = (user: TestUser, workspaceId = bed.workspaces.a.id): string =>
    bed.signIn(user, { activeWorkspaceId: workspaceId });
  const jobNamed = (name: string) => {
    const job = module.jobs?.find((candidate) => candidate.name === name);
    if (!job) throw new Error(`no job ${name}`);
    return job;
  };
  const setDay = (day: string): void => {
    bed.clock.set(`${day}T05:00:00.000Z`);
  };
  return {
    bed,
    feed,
    module,
    sources,
    sessions: {
      owner: sessionFor(bed.users.owner),
      member: sessionFor(bed.users.member),
      readonly: sessionFor(bed.users.readonly),
      ownerB: sessionFor(bed.users.ownerB, bed.workspaces.b.id),
    },
    call: (method, path, callOptions = {}) => {
      const headers: Record<string, string> = {};
      if (callOptions.session) headers[TEST_SESSION_HEADER] = callOptions.session;
      if (method !== 'GET') headers['Origin'] = PUBLIC_ORIGIN;
      let body: string | undefined;
      if (callOptions.body !== undefined && method !== 'GET') {
        body = JSON.stringify(callOptions.body);
        headers['Content-Type'] = 'application/json';
      }
      return Promise.resolve(
        app.request(`/api/v1/digest${path}`, {
          method,
          headers,
          ...(body === undefined ? {} : { body }),
        }),
      );
    },
    setDay,
    runPlan: async (day, workspace = bed.workspaces.a) => {
      setDay(day);
      await bed.inWorkspace(workspace, (ctx) => ctx.enqueue(jobNamed('digest.plan'), {}));
      await bed.settle();
    },
    runSend: async (userId, period, workspace = bed.workspaces.a) => {
      await bed.inWorkspace(workspace, (ctx) =>
        ctx.enqueue(jobNamed('digest.send'), { userId, period }),
      );
      await bed.settle();
    },
    inA: (fn, workspace = bed.workspaces.a) => bed.inWorkspace(workspace, fn),
  };
}

/** Writes (or replaces) a setting straight into the table, switched on unless said otherwise. */
export async function setUp(
  t: DigestBed,
  user: TestUser,
  values: Partial<typeof schema.digestSettings.$inferInsert> = {},
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<void> {
  await t.inA(async (ctx) => {
    const row = { ...DEFAULT_DIGEST_SETTINGS, enabled: true, ...values };
    await ctx.db
      .insert(schema.digestSettings)
      .values({ workspaceId: ctx.workspaceId, userId: user.id, ...row })
      .onConflictDoUpdate({
        target: [schema.digestSettings.workspaceId, schema.digestSettings.userId],
        set: row,
      });
  }, workspace);
}

export interface RunView {
  readonly period: string;
  readonly status: DigestRunStatus;
  readonly failure: string | null;
  readonly points: number | null;
  readonly attempts: number;
}

/** The runs of one person in the given periods (runs are never deleted), oldest first. */
export async function runsOf(
  t: DigestBed,
  user: TestUser,
  periods: readonly string[] | 'all',
  workspace: TestWorkspace = t.bed.workspaces.a,
): Promise<RunView[]> {
  return t.inA(
    (ctx) =>
      ctx.db
        .select({
          period: schema.digestRuns.period,
          status: schema.digestRuns.status,
          failure: schema.digestRuns.failure,
          points: schema.digestRuns.points,
          attempts: schema.digestRuns.attempts,
        })
        .from(schema.digestRuns)
        .where(
          and(
            eq(schema.digestRuns.userId, user.id),
            eq(schema.digestRuns.workspaceId, ctx.workspaceId),
            periods === 'all' ? undefined : inArray(schema.digestRuns.period, [...periods]),
          ),
        )
        .orderBy(asc(schema.digestRuns.ranAt), asc(schema.digestRuns.period)),
    workspace,
  );
}

export async function readJson<T = unknown>(response: Response, status = 200): Promise<T> {
  const text = await response.text();
  if (response.status !== status) {
    throw new Error(`expected ${String(status)}, got ${String(response.status)}: ${text}`);
  }
  return JSON.parse(text) as T;
}

export async function errorOf(
  response: Response,
): Promise<{ status: number; code: string; details: unknown }> {
  const body = (await response.json()) as { error: { code: string; details?: unknown } };
  return { status: response.status, code: body.error.code, details: body.error.details };
}
