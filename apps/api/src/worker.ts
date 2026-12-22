// Entry point of the background worker: event dispatcher, event handlers, jobs and cron.
import { identitySettings, loadEnv, smtpSettings } from './env.ts';
import { allJobs, createHandlerIndex, createRuntime, kernelJobs } from './kernel/bootstrap.ts';
import { startDispatchLoop } from './kernel/events/dispatch-loop.ts';
import { createPgBossQueue } from './kernel/jobs/queue.ts';
import { startJobWorkers } from './kernel/jobs/runner.ts';
import { createLogger } from './kernel/logger.ts';
import type { Mailer } from './kernel/mailer/mailer.ts';
import { createSmtpMailer } from './kernel/mailer/smtp.ts';
import { modules } from './modules/index.ts';

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL, secrets: env.secretValues });
for (const warning of env.warnings) logger.warn(warning);

const queue = createPgBossQueue({
  connectionString: env.DATABASE_URL,
  logger,
  instanceName: 'worker',
  maintenance: true,
});
await queue.start();

const smtp = smtpSettings(env);
const mailer: Mailer = smtp
  ? createSmtpMailer(smtp)
  : {
      // Development without a mail catcher: the job fails visibly instead of losing the mail.
      send: () => Promise.reject(new Error('No mail server configured (SMTP_HOST)')),
    };

const { runtime, database } = createRuntime({
  databaseUrl: env.DATABASE_URL,
  fileStorageRoot: env.fileStorageRoot,
  masterKeys: env.masterKeys,
  logger,
  jobs: queue,
  systemMail: { mailer, configured: smtp !== undefined, publicUrl: env.PUBLIC_URL },
});
const handlers = createHandlerIndex(modules);
const jobs = allJobs(modules, kernelJobs({ runtime, mailer, settings: identitySettings(env) }));
await startJobWorkers(runtime, queue, jobs, handlers);
const dispatcher = startDispatchLoop(runtime, handlers);
logger.info('worker started', { jobs: jobs.map((job) => job.name) });

let stopping = false;
async function shutdown(signal: string): Promise<void> {
  if (stopping) return;
  stopping = true;
  logger.info('worker shutting down', { signal });
  // Stop taking new work first, let running jobs finish, then close the pool.
  await dispatcher.stop();
  await queue.stop();
  await database.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
