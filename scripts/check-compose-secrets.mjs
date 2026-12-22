// Fails if a service of the production stack can see a secret it does not need – above all, if
// API or worker could read the password of the migrator role (schema owner: may disable triggers
// and is not bound by row-level security). Renders every combination of the compose files with
// `docker compose config` (renders only: nothing is built, pulled or started), with the example
// settings of infra/.env.production.example and an invented marker value for every secret.
// Usage: pnpm check:compose   (needs the Docker CLI with Compose v2)
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const infra = join(root, 'infra');

// Secret -> the services that may see it (as a value, as NAME_FILE or as a Docker secret).
// The Docker secret of a variable has the same name in lower case.
const ALLOWED = {
  DB_POSTGRES_PASSWORD: ['postgres', 'restore'],
  DB_MIGRATOR_PASSWORD: ['postgres', 'migrate'],
  DB_APP_PASSWORD: ['postgres', 'api', 'worker'],
  DB_BACKUP_PASSWORD: ['postgres', 'backup', 'restore'],
  RESTIC_PASSWORD: ['backup', 'restore'],
  AUTH_SECRET: ['api', 'worker'],
  SETUP_TOKEN: ['api', 'worker'],
  SMTP_PASSWORD: ['api', 'worker'],
  SECRETS_MASTER_KEY_V1: ['api', 'worker'],
  SECRETS_MASTER_KEY_V2: ['api', 'worker'],
  SECRETS_MASTER_KEY_V3: ['api', 'worker'],
};

// What a service must receive, or it cannot start.
const REQUIRED = {
  migrate: ['DB_MIGRATOR_PASSWORD'],
  api: ['DB_APP_PASSWORD', 'AUTH_SECRET', 'SECRETS_MASTER_KEY_V1'],
  worker: ['DB_APP_PASSWORD', 'AUTH_SECRET', 'SECRETS_MASTER_KEY_V1'],
};

const OVERLAYS = ['compose.behind-proxy.yml', 'compose.docker-secrets.yml'];

/** Every subset of the overlays, each on top of the production file. */
function combinations() {
  const result = [];
  for (let mask = 0; mask < 1 << OVERLAYS.length; mask += 1) {
    result.push([
      'compose.production.yml',
      ...OVERLAYS.filter((_, index) => (mask & (1 << index)) !== 0),
    ]);
  }
  return result;
}

/** The example settings with an invented marker for every secret. */
function exampleEnv(markers) {
  const lines = readFileSync(join(infra, '.env.production.example'), 'utf8').split('\n');
  const seen = new Set();
  const out = lines.map((line) => {
    const name = /^([A-Z0-9_]+)=/.exec(line)?.[1];
    if (name && name in markers) {
      seen.add(name);
      return `${name}=${markers[name]}`;
    }
    return line;
  });
  for (const name of Object.keys(markers)) {
    if (!seen.has(name)) out.push(`${name}=${markers[name]}`);
  }
  return out.join('\n');
}

function render(files, envFile) {
  const args = ['compose', '--env-file', envFile, '--profile', 'tools'];
  for (const file of files) args.push('-f', join(infra, file));
  args.push('config', '--format', 'json');
  // A clean environment: variables of the calling shell must not take part in the rendering.
  const env = { PATH: process.env['PATH'] ?? '' };
  for (const name of ['HOME', 'DOCKER_HOST', 'DOCKER_CONFIG', 'DOCKER_CONTEXT']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const result = spawnSync('docker', args, { encoding: 'utf8', env });
  if (result.error) throw new Error(`docker could not be run: ${result.error.message}`);
  if (result.status !== 0) {
    throw new Error(`docker compose config failed for ${files.join(' + ')}:\n${result.stderr}`);
  }
  return JSON.parse(result.stdout);
}

/** Which secrets a rendered service can see. */
function secretsSeenBy(service, markers) {
  const seen = new Set();
  const environment = service.environment ?? {};
  for (const [key, value] of Object.entries(environment)) {
    for (const [name, marker] of Object.entries(markers)) {
      if (key === name && value) seen.add(name);
      if (key === `${name}_FILE` && value) seen.add(name);
      if (typeof value === 'string' && value.includes(marker)) seen.add(name);
    }
  }
  for (const secret of service.secrets ?? []) {
    const source = typeof secret === 'string' ? secret : secret.source;
    const name = String(source).toUpperCase();
    if (name in markers) seen.add(name);
  }
  // Anywhere else in the definition (command, labels, …) a marker is just as visible.
  const text = JSON.stringify({ ...service, environment: undefined });
  for (const [name, marker] of Object.entries(markers)) {
    if (text.includes(marker)) seen.add(name);
  }
  return seen;
}

const markers = Object.fromEntries(
  Object.keys(ALLOWED).map((name) => [name, `check-only-${randomBytes(9).toString('hex')}`]),
);
const dir = mkdtempSync(join(tmpdir(), 'billjack-compose-check-'));
const envFile = join(dir, 'env');
writeFileSync(envFile, exampleEnv(markers), { mode: 0o600 });

const problems = [];
try {
  for (const files of combinations()) {
    const label = files.join(' + ');
    const config = render(files, envFile);
    for (const [serviceName, service] of Object.entries(config.services ?? {})) {
      const seen = secretsSeenBy(service, markers);
      for (const name of seen) {
        if (!ALLOWED[name].includes(serviceName)) {
          problems.push(`${label}: service "${serviceName}" can see ${name}`);
        }
      }
      for (const name of REQUIRED[serviceName] ?? []) {
        if (!seen.has(name)) {
          problems.push(`${label}: service "${serviceName}" does not receive ${name}`);
        }
      }
    }
    for (const serviceName of Object.keys(REQUIRED)) {
      if (!config.services?.[serviceName]) {
        problems.push(`${label}: service "${serviceName}" is missing`);
      }
    }
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (problems.length > 0) {
  console.error(`Compose secret check failed:\n  ${problems.join('\n  ')}`);
  process.exit(1);
}
console.info(`Compose secret check passed: ${combinations().length} combinations.`);
