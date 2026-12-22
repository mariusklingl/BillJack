// Integration test against a real PostgreSQL (Testcontainers).
// Proves the two-role setup of docs/security.md §7 and that migrations run.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;

async function query<Row extends pg.QueryResultRow = Record<string, unknown>>(
  url: string,
  sql: string,
): Promise<pg.QueryResult<Row>> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query<Row>(sql);
  } finally {
    await client.end();
  }
}

beforeAll(async () => {
  database = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await database?.stop();
});

describe('database setup', () => {
  it('runs on PostgreSQL 17', async () => {
    const result = await query<{ server_version_num: string }>(
      database.appUrl,
      'show server_version_num',
    );
    expect(result.rows[0]?.server_version_num).toMatch(/^17/);
  });

  it('has applied the initial migration', async () => {
    const result = await query<{ applied: number }>(
      database.migratorUrl,
      'select count(*)::int as applied from drizzle.__drizzle_migrations',
    );
    expect(result.rows[0]?.applied).toBeGreaterThanOrEqual(1);
  });

  it('lets the migrator role run DDL', async () => {
    await query(database.migratorUrl, 'create table setup_probe (id int primary key, note text)');
  });

  it('forbids DDL for the app role', async () => {
    await expect(query(database.appUrl, 'create table app_probe (id int)')).rejects.toThrow(
      /permission denied/,
    );
    await expect(query(database.appUrl, 'drop table setup_probe')).rejects.toThrow(/must be owner/);
  });

  it('gives the app role data access to tables the migrator creates', async () => {
    await query(database.appUrl, "insert into setup_probe values (1, 'a')");
    await query(database.appUrl, "update setup_probe set note = 'b' where id = 1");
    const result = await query(database.appUrl, 'select note from setup_probe');
    expect(result.rows).toEqual([{ note: 'b' }]);
  });

  it('keeps both roles without superuser or RLS bypass', async () => {
    const result = await query(
      database.adminUrl,
      "select rolname, rolsuper, rolbypassrls, rolcreaterole from pg_roles where rolname like 'billjack_%' order by rolname",
    );
    expect(result.rows).toEqual([
      { rolname: 'billjack_app', rolsuper: false, rolbypassrls: false, rolcreaterole: false },
      { rolname: 'billjack_migrator', rolsuper: false, rolbypassrls: false, rolcreaterole: false },
    ]);
  });
});
