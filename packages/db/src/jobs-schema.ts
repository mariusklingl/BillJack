// The schema of the job queue (pg-boss). Installed and upgraded by `pnpm db:migrate` with the
// migrator role, because the app role has no DDL rights (docs/security.md §7). API and
// worker start pg-boss with `migrate: false` and only read and write rows in this schema.
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { DB_ROLES } from './roles.ts';

/** Postgres schema that holds the job tables. */
export const JOBS_SCHEMA = 'pgboss';

/**
 * Creates or upgrades the pg-boss schema, then grants the app role data access to it.
 * Idempotent; must be called with the URL of the `migrator` role.
 */
export async function installJobsSchema(migratorUrl: string): Promise<void> {
  const boss = new PgBoss({
    connectionString: migratorUrl,
    schema: JOBS_SCHEMA,
    migrate: true,
    createSchema: true,
    supervise: false,
    schedule: false,
    registerInstance: false,
    openTelemetry: { enabled: false },
    max: 1,
  });
  const errors: unknown[] = [];
  boss.on('error', (error) => errors.push(error));
  await boss.start();
  await boss.stop({ graceful: false, close: true });
  if (errors.length > 0) throw new Error('Installing the job schema failed', { cause: errors[0] });

  const client = new pg.Client({ connectionString: migratorUrl });
  await client.connect();
  try {
    await client.query(grantStatements(JOBS_SCHEMA, DB_ROLES.app, DB_ROLES.migrator));
  } finally {
    await client.end();
  }
}

/** Data access only: no DDL, no ownership. Default privileges cover tables of later upgrades. */
function grantStatements(schema: string, app: string, migrator: string): string {
  return `
    GRANT USAGE ON SCHEMA ${schema} TO ${app};
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${schema} TO ${app};
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${schema} TO ${app};
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${schema} TO ${app};
    ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA ${schema}
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${app};
    ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA ${schema}
      GRANT USAGE, SELECT ON SEQUENCES TO ${app};
    ALTER DEFAULT PRIVILEGES FOR ROLE ${migrator} IN SCHEMA ${schema}
      GRANT EXECUTE ON FUNCTIONS TO ${app};
  `;
}
