// Entry point of the HTTP server.
import { serve } from '@hono/node-server';
import { createApp } from './app.ts';
import { identitySettings, loadEnv } from './env.ts';
import { createIdentity } from './kernel/auth/identity.ts';
import { allJobs, createRuntime, kernelJobs } from './kernel/bootstrap.ts';
import { createPgBossQueue } from './kernel/jobs/queue.ts';
import { ensureQueues } from './kernel/jobs/runner.ts';
import { createLogger } from './kernel/logger.ts';
import { enqueueOnlyMailer } from './kernel/mailer/mailer.ts';
import { modules } from './modules/index.ts';

const env = loadEnv();
const logger = createLogger({ level: env.LOG_LEVEL, secrets: env.secretValues });
for (const warning of env.warnings) logger.warn(warning);

// The API only sends jobs (inside request transactions); the worker runs them.
const queue = createPgBossQueue({
  connectionString: env.DATABASE_URL,
  logger,
  instanceName: 'api',
  maintenance: false,
});
await queue.start();

const { runtime, database } = createRuntime({
  databaseUrl: env.DATABASE_URL,
  fileStorageRoot: env.fileStorageRoot,
  masterKeys: env.masterKeys,
  logger,
  jobs: queue,
  // The API only enqueues system mail; whether the worker has a mail server is told by SMTP_HOST.
  systemMail: {
    mailer: enqueueOnlyMailer,
    configured: env.SMTP_HOST !== undefined,
    publicUrl: env.PUBLIC_URL,
  },
});
const settings = identitySettings(env);
await ensureQueues(
  queue,
  allJobs(modules, kernelJobs({ runtime, mailer: enqueueOnlyMailer, settings })),
);
const identity = createIdentity(runtime, settings);
if (settings.setupToken) logger.warn('SETUP_TOKEN is set: remove it once the instance is set up');

const app = createApp({
  runtime,
  identity,
  sessions: identity.sessions,
  publicUrl: env.PUBLIC_URL,
  production: env.NODE_ENV === 'production',
  trustProxyHops: env.TRUST_PROXY_HOPS,
});

const server = serve({ fetch: app.fetch, hostname: env.API_HOST, port: env.API_PORT }, (info) => {
  logger.info('api listening', { address: info.address, port: info.port });
});

let stopping = false;
function shutdown(signal: string): void {
  if (stopping) return;
  stopping = true;
  logger.info('api shutting down', { signal });
  server.close(() => {
    void Promise.allSettled([queue.stop(), database.close()]).then(() => process.exit(0));
  });
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
