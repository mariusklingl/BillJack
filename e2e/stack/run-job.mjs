// Puts one job of the kernel's queue on the test stack (the cron would do it once an hour):
//   node e2e/stack/run-job.mjs <database-url> <job-name> [json-data]
// The job runs in the worker of the stack, with the clock of that worker.
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const { createPgBossQueue } = await import(`${root}/apps/api/src/kernel/jobs/queue.ts`);
const { createLogger } = await import(`${root}/apps/api/src/kernel/logger.ts`);

const [databaseUrl, name, data] = process.argv.slice(2);
if (!databaseUrl || !name) throw new Error('usage: run-job.mjs <database-url> <job-name> [json]');
const queue = createPgBossQueue({
  connectionString: databaseUrl,
  logger: createLogger({ level: 'error', secrets: [] }),
  instanceName: 'e2e-run-job',
  maintenance: false,
});
await queue.start();
await queue.sendMany(name, [{ data: data ? JSON.parse(data) : {} }]);
await queue.stop();
