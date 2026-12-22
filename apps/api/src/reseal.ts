// Command: re-seal every stored secret with the newest master key (docs/betrieb.md §8).
//   pnpm --filter @billjack/api reseal            – re-seals
//   pnpm --filter @billjack/api reseal --check    – counts only, writes nothing
// In the container: docker compose -f infra/compose.production.yml run --rm --no-deps api \
//   node src/reseal.ts [--check]
// Exit code 0: every secret is readable; 1: at least one could not be opened (see the summary);
// 2: wrong arguments or configuration. Prints counts only – never a secret.
import { loadEnv } from './env.ts';
import { createRuntime } from './kernel/bootstrap.ts';
import { formatResealSummary, resealAll } from './kernel/crypto/reseal.ts';
import { createLogger } from './kernel/logger.ts';
import { sealedSecretHolders } from './modules/index.ts';

const args = process.argv.slice(2);
const unknown = args.filter((arg) => arg !== '--check');
if (unknown.length > 0) {
  process.stderr.write('usage: reseal [--check]\n');
  process.exit(2);
}
const check = args.includes('--check');

let env: ReturnType<typeof loadEnv>;
try {
  env = loadEnv();
} catch (error) {
  // The message names variables only, never values.
  process.stderr.write(`${error instanceof Error ? error.message : 'Invalid configuration'}\n`);
  process.exit(2);
}
const logger = createLogger({ level: env.LOG_LEVEL, secrets: env.secretValues });
const { runtime, database } = createRuntime({
  databaseUrl: env.DATABASE_URL,
  fileStorageRoot: env.fileStorageRoot,
  masterKeys: env.masterKeys,
  logger,
  // Re-sealing queues nothing.
  jobs: { send: () => Promise.reject(new Error('reseal queues no jobs')) },
});

let exitCode = 0;
try {
  const summary = await resealAll(runtime, sealedSecretHolders(), { check });
  process.stdout.write(`${formatResealSummary(summary).join('\n')}\n`);
  if (summary.total.unreadable > 0) exitCode = 1;
} finally {
  await database.close();
}
process.exit(exitCode);
