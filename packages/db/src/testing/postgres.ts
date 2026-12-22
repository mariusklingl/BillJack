// Test helper: a throw-away PostgreSQL in Docker (Testcontainers), set up exactly like the
// development and production database – same image, same role bootstrap script, all
// migrations applied. Services are tested against this, never against mocks
// (docs/conventions.md §Tests).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import { runMigrations } from '../migrate.ts';
import { DB_ROLES } from '../roles.ts';

const REPO_ROOT = path.join(import.meta.dirname, '..', '..', '..', '..');
const COMPOSE_FILE = path.join(REPO_ROOT, 'infra', 'docker-compose.dev.yml');
const ROLES_SCRIPT = path.join(REPO_ROOT, 'infra', 'postgres', 'init', '10-roles.sh');

// Invented credentials that exist only inside the throw-away container.
const DATABASE = 'billjack_test';
const PASSWORDS = { admin: 'test-admin', migrator: 'test-migrator', app: 'test-app' } as const;

/** The Postgres image of the dev environment, so tests and development never drift apart. */
export function postgresImage(): string {
  const compose = readFileSync(COMPOSE_FILE, 'utf8');
  const match = /image:\s*(postgres:\S+)/.exec(compose);
  if (!match?.[1]) throw new Error(`No postgres image found in ${COMPOSE_FILE}`);
  return match[1];
}

export interface TestDatabase {
  /** Connection as the migrator role (DDL). */
  migratorUrl: string;
  /** Connection as the app role (data only) – what services use. */
  appUrl: string;
  /** Connection as the superuser – only for assertions about the setup itself. */
  adminUrl: string;
  stop: () => Promise<void>;
}

export async function startTestDatabase(
  options: { migrate?: boolean } = {},
): Promise<TestDatabase> {
  const container: StartedPostgreSqlContainer = await new PostgreSqlContainer(postgresImage())
    .withDatabase(DATABASE)
    .withUsername('postgres')
    .withPassword(PASSWORDS.admin)
    .withEnvironment({
      BILLJACK_MIGRATOR_PASSWORD: PASSWORDS.migrator,
      BILLJACK_APP_PASSWORD: PASSWORDS.app,
    })
    .withCopyFilesToContainer([
      { source: ROLES_SCRIPT, target: '/docker-entrypoint-initdb.d/10-roles.sh', mode: 0o755 },
    ])
    .start();

  const urlFor = (user: string, password: string): string => {
    const url = new URL(container.getConnectionUri());
    url.username = user;
    url.password = password;
    return url.toString();
  };

  const database: TestDatabase = {
    adminUrl: container.getConnectionUri(),
    migratorUrl: urlFor(DB_ROLES.migrator, PASSWORDS.migrator),
    appUrl: urlFor(DB_ROLES.app, PASSWORDS.app),
    stop: async () => {
      await container.stop();
    },
  };

  if (options.migrate ?? true) await runMigrations(database.migratorUrl);
  return database;
}
