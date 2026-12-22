import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema/index.ts';

export type Database = NodePgDatabase<typeof schema>;

/** A transaction opened with `db.transaction(…)`. Services receive it through the `Ctx`. */
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** For repository helpers that work inside and outside a transaction. */
export type DbOrTx = Database | Tx;

export interface DatabaseHandle {
  db: Database;
  pool: pg.Pool;
  close: () => Promise<void>;
}

/** Opens a connection pool. API and worker pass the URL of the `app` role. */
export function createDatabase(connectionString: string): DatabaseHandle {
  const pool = new pg.Pool({ connectionString, max: 10 });
  const db = drizzle({ client: pool, schema });
  return { db, pool, close: () => pool.end() };
}
