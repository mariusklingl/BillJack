// Runs jobs in the worker: validates the stored data, opens the unit of work (workspace or
// system) and calls the handler. Cron schedules use Europe/Berlin; a workspace cron job runs
// once for every active workspace.
import { clockFor } from '../clock.ts';
import type { JobDefinition, SystemCtx } from '../contract.ts';
import { runInWorkspace } from '../ctx/unit-of-work.ts';
import { listActiveWorkspaceIds, loadWorkspace } from '../ctx/workspace-info.ts';
import { deliverEvent, EVENT_DELIVERY_QUEUE } from '../events/dispatcher.ts';
import type { HandlerIndex } from '../events/handlers.ts';
import type { KernelRuntime } from '../runtime.ts';
import { assertQualifiedName, CRON_TICK, jobEnvelopeSchema } from './envelope.ts';
import {
  DEFAULT_QUEUE_SETTINGS,
  type FailedJob,
  type JobQueue,
  type QueueSettings,
  type ReceivedJob,
} from './queue.ts';

export type AnyJob = JobDefinition<unknown>;

export interface JobSettings {
  /** Retry behaviour of module jobs (their own `retryLimit` wins). */
  readonly jobs: QueueSettings;
  /** Retry behaviour of event deliveries. */
  readonly eventDelivery: QueueSettings;
}

export const DEFAULT_JOB_SETTINGS: JobSettings = {
  jobs: DEFAULT_QUEUE_SETTINGS,
  eventDelivery: DEFAULT_QUEUE_SETTINGS,
};

/** Checks names and cron data once, at start-up. */
export function validateJobs(jobs: readonly AnyJob[]): void {
  const names = new Set<string>();
  for (const job of jobs) {
    assertQualifiedName('job', job.name);
    if (names.has(job.name) || job.name === EVENT_DELIVERY_QUEUE) {
      throw new Error(`Job "${job.name}" is registered twice`);
    }
    names.add(job.name);
    if (job.cron !== undefined && !job.schema.safeParse({}).success) {
      throw new Error(`Cron job "${job.name}" must accept {} as its data`);
    }
  }
}

function settingsOf(job: AnyJob, settings: JobSettings): QueueSettings {
  return job.retryLimit === undefined
    ? settings.jobs
    : { ...settings.jobs, retryLimit: job.retryLimit };
}

/** Creates the queues; API (to send) and worker (to work) both call it at start-up. */
export async function ensureQueues(
  queue: JobQueue,
  jobs: readonly AnyJob[],
  settings: JobSettings = DEFAULT_JOB_SETTINGS,
): Promise<void> {
  validateJobs(jobs);
  await queue.ensureQueue(EVENT_DELIVERY_QUEUE, settings.eventDelivery);
  for (const job of jobs) await queue.ensureQueue(job.name, settingsOf(job, settings));
}

async function runJob(
  runtime: KernelRuntime,
  queue: JobQueue,
  job: AnyJob,
  received: ReceivedJob,
): Promise<void> {
  const envelope = jobEnvelopeSchema.parse(received.data);

  if (envelope.kind === 'cron') {
    if (job.scope === 'system') {
      const data = job.schema.parse({});
      const ctx: SystemCtx = { requestId: `job:${received.id}`, clock: { now: runtime.now } };
      await job.handle(ctx, data);
      return;
    }
    const workspaceIds = await listActiveWorkspaceIds(runtime.db);
    await queue.sendMany(
      job.name,
      workspaceIds.map((workspaceId) => ({
        data: { kind: 'run', workspaceId, requestId: `cron:${received.id}`, data: {} },
        singletonKey: `cron:${received.id}:${workspaceId}`,
      })),
    );
    return;
  }

  const data = job.schema.parse(envelope.data);
  const requestId = `job:${received.id}`;
  if (job.scope === 'system') {
    await job.handle({ requestId, clock: { now: runtime.now } }, data);
    return;
  }

  if (!envelope.workspaceId) throw new Error(`Workspace job ${job.name} without workspace`);
  const workspace = await loadWorkspace(runtime.db, envelope.workspaceId);
  if (!workspace || workspace.disabled) {
    runtime.logger.warn('job skipped: workspace missing or locked', { job: job.name });
    return;
  }
  const unit = {
    workspaceId: workspace.id,
    actor: { kind: 'job', name: job.name } as const,
    role: 'owner' as const,
    requestId,
    clock: clockFor(workspace.timezone, runtime.now),
  };
  if (job.scope === 'workspace_steps') {
    // No transaction around the handler: each step is its own unit of work.
    await job.handle(
      {
        workspaceId: unit.workspaceId,
        requestId,
        clock: unit.clock,
        step: (fn) => runInWorkspace(runtime, unit, fn),
      },
      data,
    );
    return;
  }
  await runInWorkspace(runtime, unit, (ctx) => job.handle(ctx, data));
}

/** Registers the handlers of all jobs and event deliveries and the cron schedules (worker). */
export async function startJobWorkers(
  runtime: KernelRuntime,
  queue: JobQueue,
  jobs: readonly AnyJob[],
  handlers: HandlerIndex,
  settings: JobSettings = DEFAULT_JOB_SETTINGS,
): Promise<void> {
  await ensureQueues(queue, jobs, settings);
  await queue.work(EVENT_DELIVERY_QUEUE, async (received) => {
    await deliverEvent(runtime, handlers, received.data);
  });
  for (const job of jobs) {
    await queue.work(job.name, (received) => runJob(runtime, queue, job, received));
    if (job.cron !== undefined) await queue.schedule(job.name, job.cron, CRON_TICK);
  }
}

export interface FailedJobView {
  readonly id: string;
  readonly name: string;
  readonly workspaceId: string | null;
  readonly retryCount: number;
  readonly failedAt: string | null;
}

/**
 * Jobs that failed after their last retry – the "visible failure" of docs/architecture.md §11.
 * A service for now; the route (job overview) comes with the interface.
 */
export async function listFailedJobs(
  queue: JobQueue,
  jobs: readonly AnyJob[],
  filter: { readonly workspaceId?: string } = {},
): Promise<FailedJobView[]> {
  const names = [EVENT_DELIVERY_QUEUE, ...jobs.map((job) => job.name)];
  const result: FailedJobView[] = [];
  for (const name of names) {
    const failed: FailedJob[] = await queue.failed(
      name,
      filter.workspaceId ? { workspaceId: filter.workspaceId } : undefined,
    );
    for (const job of failed) {
      const workspaceId =
        typeof job.data === 'object' &&
        job.data !== null &&
        'workspaceId' in job.data &&
        typeof job.data.workspaceId === 'string'
          ? job.data.workspaceId
          : null;
      result.push({
        id: job.id,
        name: job.name,
        workspaceId,
        retryCount: job.retryCount,
        failedAt: job.failedAt?.toISOString() ?? null,
      });
    }
  }
  return result;
}
