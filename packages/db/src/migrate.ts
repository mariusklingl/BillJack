import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './client.ts';
import { installJobsSchema } from './jobs-schema.ts';

export const MIGRATIONS_FOLDER = path.join(import.meta.dirname, '..', 'migrations');

/**
 * Applies all pending migrations and installs or upgrades the job queue schema.
 * Must be called with the URL of the `migrator` role.
 */
export async function runMigrations(migratorUrl: string): Promise<void> {
  const handle = createDatabase(migratorUrl);
  try {
    await migrate(handle.db, { migrationsFolder: MIGRATIONS_FOLDER });
  } finally {
    await handle.close();
  }
  await installJobsSchema(migratorUrl);
}
