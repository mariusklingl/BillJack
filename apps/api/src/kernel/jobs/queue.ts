// pg-boss behind a small interface of our own: the rest of the kernel and all modules only see
// `JobSender` (inside a unit of work) or `JobQueue` (worker start-up). pg-boss runs with
// `migrate: false` – its schema is installed by `pnpm db:migrate` with the migrator role.
import type { Tx } from '@billjack/db';
import { JOBS_SCHEMA } from '@billjack/db/jobs-schema';
import { sql } from 'drizzle-orm';
import { fromDrizzle, PgBoss } from 'pg-boss';
import type { Logger } from '../logger.ts';

/** Time zone of every cron expression. */
export const CRON_TIME_ZONE = 'Europe/Berlin';

export interface QueueSettings {
  /** Retries after the first attempt; then the job stays visible as failed. */
  readonly retryLimit: number;
  readonly retryDelaySeconds: number;
  readonly retryBackoff: boolean;
  readonly retryDelayMaxSeconds?: number;
  /** How long one attempt may run. */
  readonly expireInSeconds?: number;
}

export const DEFAULT_QUEUE_SETTINGS: QueueSettings = {
  retryLimit: 5,
  retryDelaySeconds: 10,
  retryBackoff: true,
  retryDelayMaxSeconds: 3_600,
  expireInSeconds: 15 * 60,
};

export interface SendOptions {
  readonly startAfter?: Date;
  /** At most one queued job (created or waiting for retry) with this key per queue. */
  readonly singletonKey?: string;
}

/** What a unit of work needs: schedule a job in its own transaction. */
export interface JobSender {
  send(tx: Tx, queue: string, data: object, options?: SendOptions): Promise<void>;
}

export interface ReceivedJob {
  readonly id: string;
  readonly name: string;
  readonly data: unknown;
  readonly retryCount: number;
}

export interface FailedJob {
  readonly id: string;
  readonly name: string;
  readonly data: unknown;
  readonly retryCount: number;
  readonly failedAt: Date | null;
}

/** The whole queue, for API and worker start-up. */
export interface JobQueue extends JobSender {
  start(): Promise<void>;
  stop(): Promise<void>;
  ensureQueue(name: string, settings: QueueSettings): Promise<void>;
  /** Outside of any transaction – for fan-out of cron jobs. */
  sendMany(queue: string, items: readonly { data: object; singletonKey?: string }[]): Promise<void>;
  work(queue: string, handler: (job: ReceivedJob) => Promise<void>): Promise<void>;
  schedule(queue: string, cron: string, data: object): Promise<void>;
  failed(queue: string, data?: object): Promise<FailedJob[]>;
  /** Runs every ready job with the registered handlers until nothing is ready (tests). */
  drain(): Promise<number>;
}

export interface PgBossQueueOptions {
  readonly connectionString: string;
  readonly logger: Logger;
  /** Shown in the instance registry, e.g. `api` or `worker`. */
  readonly instanceName: string;
  /** Only the worker maintains queues and sends cron jobs. */
  readonly maintenance: boolean;
  readonly pollingIntervalSeconds?: number;
}

export function createPgBossQueue(options: PgBossQueueOptions): JobQueue {
  const boss = new PgBoss({
    connectionString: options.connectionString,
    schema: JOBS_SCHEMA,
    application_name: `billjack-${options.instanceName}`,
    instanceName: options.instanceName,
    // The app role has no DDL rights: no migration, no reindex, no partitioned statistics.
    migrate: false,
    createSchema: false,
    reindex: false,
    persistQueueStats: false,
    supervise: options.maintenance,
    schedule: options.maintenance,
    openTelemetry: { enabled: false },
    max: 5,
  });
  const logger = options.logger.child({ component: 'jobs' });
  boss.on('error', (error) => logger.error('job queue error', { error }));
  boss.on('warning', (warning) => logger.warn('job queue warning', { warning: warning.message }));

  const pollingIntervalSeconds = options.pollingIntervalSeconds ?? 2;

  return {
    start: async () => {
      await boss.start();
    },
    stop: async () => {
      await boss.stop({ graceful: true, timeout: 20_000 });
    },

    ensureQueue: async (name, settings) => {
      const queueOptions = {
        retryLimit: settings.retryLimit,
        retryDelay: settings.retryDelaySeconds,
        retryBackoff: settings.retryBackoff,
        ...(settings.retryDelayMaxSeconds === undefined
          ? {}
          : { retryDelayMax: settings.retryDelayMaxSeconds }),
        ...(settings.expireInSeconds === undefined
          ? {}
          : { expireInSeconds: settings.expireInSeconds }),
      };
      const existing = await boss.getQueue(name);
      if (existing) await boss.updateQueue(name, queueOptions);
      else await boss.createQueue(name, queueOptions);
    },

    send: async (tx, queue, data, sendOptions = {}) => {
      const db = fromDrizzle(tx, sql);
      if (sendOptions.singletonKey !== undefined) {
        // Serialise senders of the same key, then look for a job that is still waiting.
        const lockName = `${queue}\n${sendOptions.singletonKey}`;
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${lockName}, 0))`);
        const waiting = await boss.findJobs(queue, {
          key: sendOptions.singletonKey,
          queued: true,
          limit: 1,
          db,
        });
        if (waiting.length > 0) return;
      }
      await boss.send(queue, data, {
        db,
        ...(sendOptions.startAfter ? { startAfter: sendOptions.startAfter } : {}),
        ...(sendOptions.singletonKey === undefined
          ? {}
          : { singletonKey: sendOptions.singletonKey }),
      });
    },

    sendMany: async (queue, items) => {
      if (items.length === 0) return;
      await boss.insert(
        queue,
        items.map((item) => ({
          data: item.data,
          ...(item.singletonKey === undefined ? {} : { singletonKey: item.singletonKey }),
        })),
      );
    },

    work: async (queue, handler) => {
      // One job per fetch, so a failing job never takes others with it. While a fetch finds a job
      // the worker fetches again at once: a backlog (an import, a year of demo data) is worked off
      // without the idle pause between two jobs; an empty queue is polled at the base interval.
      await boss.work<unknown>(
        queue,
        { batchSize: 1, pollingIntervalSeconds, burstWhenBatchFull: true },
        async (jobs) => {
          for (const job of jobs) {
            await handler({
              id: job.id,
              name: job.name,
              data: job.data,
              retryCount: job.retryCount,
            });
          }
        },
      );
    },

    schedule: async (queue, cron, data) => {
      await boss.schedule(queue, cron, data, { tz: CRON_TIME_ZONE });
    },

    failed: async (queue, data) => {
      const jobs = await boss.findJobs<unknown>(queue, {
        where: { state: 'failed', ...(data ? { data } : {}) },
        orderBy: { completedOn: 'desc' },
        limit: 1_000,
      });
      return jobs.map((job) => ({
        id: job.id,
        name: job.name,
        data: job.data,
        retryCount: job.retryCount,
        failedAt: job.completedOn,
      }));
    },

    drain: async () => {
      let total = 0;
      for (;;) {
        const { processed } = await boss.drain({ timeoutSeconds: 30 });
        total += processed;
        if (processed === 0) return total;
      }
    },
  };
}
