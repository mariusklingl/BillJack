// Starts the API for the end-to-end tests on a throwaway database:
//   1. a fresh PostgreSQL container with the roles of infra/postgres/init (no data, no users),
//   2. the migrations as the migrator role,
//   3. the API on E2E_API_PORT with a setup token, so the tests can run the first-start setup.
// Playwright starts this as a web server and stops it after the run; the container is removed.
// All values are invented and valid only for this throwaway stack.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { startFakeAi } from './fake-ai.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const dbPort = Number(process.env['E2E_DB_PORT'] ?? 54329);
const apiPort = Number(process.env['E2E_API_PORT'] ?? 3100);
// One label per API port: a second checkout that runs its tests in parallel keeps its container.
const label = `billjack-e2e-${apiPort}`;
const container = `${label}-${process.pid}`;
const image = 'postgres:17.12-alpine';
// A mail catcher (Mailpit) takes every mail of the tests; the development environment's one is
// shared, the tests find their mails by their own invented recipient addresses.
const smtpHost = process.env['E2E_SMTP_HOST'] ?? '127.0.0.1';
const smtpPort = process.env['E2E_SMTP_PORT'] ?? '1025';
const fakeAiPort = apiPort + 100;
const cache = resolve(root, 'e2e/.cache');
const passwords = {
  postgres: 'e2e-only-postgres-password',
  migrator: 'e2e-only-migrator-password',
  app: 'e2e-only-app-password',
};

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: 'inherit', cwd: root, ...options });
  if (result.status !== 0) throw new Error(`${command} ${args[0] ?? ''} failed`);
}

function docker(args, options = {}) {
  return spawnSync('docker', args, { cwd: root, encoding: 'utf8', ...options });
}

function removeContainers() {
  const stale = docker(['ps', '-aq', '--filter', `label=${label}`]).stdout.trim();
  if (stale) docker(['rm', '-f', ...stale.split('\n')]);
}

removeContainers();
run('docker', [
  'run',
  '-d',
  '--rm',
  '--name',
  container,
  '--label',
  label,
  '-p',
  `127.0.0.1:${dbPort}:5432`,
  '-e',
  'POSTGRES_DB=billjack',
  '-e',
  'POSTGRES_USER=postgres',
  '-e',
  `POSTGRES_PASSWORD=${passwords.postgres}`,
  '-e',
  `BILLJACK_MIGRATOR_PASSWORD=${passwords.migrator}`,
  '-e',
  `BILLJACK_APP_PASSWORD=${passwords.app}`,
  '-v',
  `${resolve(root, 'infra/postgres/init')}:/docker-entrypoint-initdb.d:ro`,
  image,
]);

// Playwright may end this script with SIGKILL, which no handler sees: a detached watchdog removes
// the container as soon as this process is gone.
spawn(
  'sh',
  [
    '-c',
    'while kill -0 "$1" 2>/dev/null; do sleep 1; done; docker rm -f "$2" >/dev/null 2>&1',
    'watchdog',
    String(process.pid),
    container,
  ],
  { detached: true, stdio: 'ignore' },
).unref();

let api;
let stopping = false;
const workers = [];
function stop() {
  if (stopping) return;
  stopping = true;
  api?.kill('SIGTERM');
  for (const worker of workers) worker.kill('SIGTERM');
  docker(['rm', '-f', container]);
  process.exit(0);
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
process.on('exit', () => {
  if (!stopping) docker(['rm', '-f', container]);
});

// The init scripts restart the server once; wait until the app role can log in over TCP.
const deadline = Date.now() + 60_000;
for (;;) {
  const probe = docker([
    'exec',
    '-e',
    `PGPASSWORD=${passwords.app}`,
    container,
    'psql',
    '-h',
    '127.0.0.1',
    '-U',
    'billjack_app',
    '-d',
    'billjack',
    '-c',
    'select 1',
  ]);
  if (probe.status === 0) break;
  if (Date.now() > deadline) throw new Error('PostgreSQL for e2e did not start');
  await sleep(500);
}

const databaseUrl = (role, password) =>
  `postgres://${role}:${password}@127.0.0.1:${dbPort}/billjack`;

run('node', ['packages/db/src/cli/migrate.ts'], {
  env: {
    PATH: process.env['PATH'] ?? '',
    DATABASE_MIGRATOR_URL: databaseUrl('billjack_migrator', passwords.migrator),
  },
});

const masterKey = randomBytes(32).toString('base64');
const authSecret = randomBytes(32).toString('base64url');
// Not under test-results/: Playwright empties that at every start, a stack may outlive it.
const filesDirectory = resolve(cache, `files-${apiPort}`);
rmSync(filesDirectory, { recursive: true, force: true });
const clockFile = resolve(cache, `clock-offset-${apiPort}.txt`);
mkdirSync(cache, { recursive: true });
writeFileSync(clockFile, '0');

// The stand-in for the AI provider (https on the loopback address); the worker trusts its certificate.
const fakeAi = await startFakeAi({ port: fakeAiPort, tlsDirectory: resolve(cache, 'tls') });

const common = {
  PATH: process.env['PATH'] ?? '',
  API_HOST: '127.0.0.1',
  API_PORT: String(apiPort),
  PUBLIC_URL: process.env['E2E_PUBLIC_URL'] ?? 'http://127.0.0.1:5174',
  DATABASE_URL: databaseUrl('billjack_app', passwords.app),
  FILE_STORAGE_DIR: filesDirectory,
  SECRETS_MASTER_KEY_V1: masterKey,
  AUTH_SECRET: authSecret,
  SETUP_TOKEN: process.env['E2E_SETUP_TOKEN'] ?? 'e2e-only-setup-token-0123456789',
  PASSWORD_BREACH_CHECK: 'off',
  LOG_LEVEL: 'warn',
  // Private targets only for this throwaway stack: the mail catcher and the AI stand-in.
  MAIL_ALLOW_PRIVATE_HOSTS: 'true',
  AI_ALLOW_PRIVATE_HOSTS: 'true',
  SMTP_HOST: smtpHost,
  SMTP_PORT: smtpPort,
  SMTP_FROM: 'billjack@billjack.example',
};

// What a second process (the demo data, the job trigger) needs to join this stack.
writeFileSync(
  resolve(cache, `stack-${apiPort}.json`),
  JSON.stringify({
    databaseUrl: common.DATABASE_URL,
    fileStorageDir: filesDirectory,
    masterKey,
    publicUrl: common.PUBLIC_URL,
    fakeAiUrl: `https://127.0.0.1:${fakeAiPort}`,
    clockFile,
  }),
  { mode: 0o600 },
);

api = spawn('node', ['apps/api/src/main.ts'], {
  cwd: root,
  stdio: 'inherit',
  env: { ...common, NODE_ENV: 'test', NODE_EXTRA_CA_CERTS: fakeAi.cert },
});
api.on('exit', (code) => {
  if (!stopping) {
    console.error(`API exited with code ${code ?? 'null'}`);
    docker(['rm', '-f', container]);
    process.exit(1);
  }
});

// The worker runs the jobs (mail, receipt reading, subscriptions, weekly letter). It runs as
// "development" so that it may talk plain SMTP to the loopback mail catcher; its clock can be set
// forward through the offset file. E2E_WORKER=off starts none (the demo data brings its own).
// E2E_WORKERS=<n> starts several (default: one, as in production; the demo data produce thousands
// of events, which several workers hand out faster).
const workerCount =
  process.env['E2E_WORKER'] === 'off' ? 0 : Number(process.env['E2E_WORKERS'] ?? 1);
for (let index = 0; index < workerCount; index += 1) {
  const worker = spawn(
    'node',
    ['--import', resolve(root, 'e2e/stack/clock-shift.mjs'), 'apps/api/src/worker.ts'],
    {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...common,
        NODE_ENV: 'development',
        NODE_EXTRA_CA_CERTS: fakeAi.cert,
        E2E_CLOCK_OFFSET_FILE: clockFile,
      },
    },
  );
  workers.push(worker);
  worker.on('exit', (code) => {
    if (!stopping) {
      console.error(`Worker exited with code ${code ?? 'null'}`);
      docker(['rm', '-f', container]);
      process.exit(1);
    }
  });
}
process.on('exit', () => {
  for (const worker of workers) worker.kill('SIGTERM');
  fakeAi.close();
  rmSync(resolve(cache, `stack-${apiPort}.json`), { force: true });
});
