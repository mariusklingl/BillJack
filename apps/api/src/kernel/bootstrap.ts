// Building blocks API, worker and tests use to assemble a kernel.
import { createDatabase, type DatabaseHandle } from '@billjack/db';
import { auditHandler } from './audit/audit-log.ts';
import { systemNow, type Now } from './clock.ts';
import type { ModuleManifest } from './contract.ts';
import { SecretKeyring } from './crypto/keyring.ts';
import { fromModuleHandler, HandlerIndex } from './events/handlers.ts';
import { createFilesystemStorage } from './files/filesystem-storage.ts';
import { idempotencyCleanupJob } from './http/idempotency.ts';
import type { AnyJob } from './jobs/runner.ts';
import type { JobSender } from './jobs/queue.ts';
import type { Logger } from './logger.ts';
import { createSystemMailJob } from './mailer/mail-job.ts';
import { enqueueOnlyMailer, type Mailer } from './mailer/mailer.ts';
import { createIdentityCleanupJob, type CleanupSettings } from './security-events/cleanup-job.ts';
import { moduleHandlers, moduleJobs } from './registry/registry.ts';
import type { KernelRuntime, SystemMailRuntime } from './runtime.ts';

export interface RuntimeConfig {
  readonly databaseUrl: string;
  readonly fileStorageRoot: string;
  readonly masterKeys: ReadonlyMap<number, Uint8Array>;
  readonly logger: Logger;
  readonly jobs: JobSender;
  readonly now?: Now;
  /** Default: no mail server (processes that never send mail, e.g. most tests). */
  readonly systemMail?: SystemMailRuntime;
}

export function createRuntime(config: RuntimeConfig): {
  runtime: KernelRuntime;
  database: DatabaseHandle;
} {
  const database = createDatabase(config.databaseUrl);
  database.pool.on('error', (error) => config.logger.error('database pool error', { error }));
  return {
    database,
    runtime: {
      db: database.db,
      jobs: config.jobs,
      storage: createFilesystemStorage(config.fileStorageRoot),
      keyring: new SecretKeyring(config.masterKeys),
      logger: config.logger,
      now: config.now ?? systemNow,
      systemMail: config.systemMail ?? {
        mailer: enqueueOnlyMailer,
        configured: false,
        publicUrl: 'http://localhost',
      },
    },
  };
}

export interface KernelJobDeps {
  readonly runtime: KernelRuntime;
  /** The worker's SMTP mailer; processes that only enqueue pass `enqueueOnlyMailer`. */
  readonly mailer: Mailer;
  readonly settings: CleanupSettings;
}

/** Jobs of the kernel itself. Some need infrastructure, so they are built per process. */
export function kernelJobs(deps: KernelJobDeps): AnyJob[] {
  return [
    idempotencyCleanupJob,
    createSystemMailJob({ keyring: deps.runtime.keyring, mailer: deps.mailer }),
    createIdentityCleanupJob({ runtime: deps.runtime, settings: deps.settings }),
  ];
}

/** Every job of kernel and modules. */
export function allJobs(modules: readonly ModuleManifest[], kernel: readonly AnyJob[]): AnyJob[] {
  return [...kernel, ...moduleJobs(modules)];
}

/** The audit handler plus the handlers of all modules. */
export function createHandlerIndex(modules: readonly ModuleManifest[]): HandlerIndex {
  return new HandlerIndex([auditHandler, ...moduleHandlers(modules).map(fromModuleHandler)]);
}
