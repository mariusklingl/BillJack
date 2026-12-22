// Integration test: the job queue schema is installed by the migrator, the app role can use it
// without any DDL right (docs/security.md §7).
import pg from 'pg';
import { PgBoss } from 'pg-boss';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { installJobsSchema, JOBS_SCHEMA } from './jobs-schema.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;

beforeAll(async () => {
  database = await startTestDatabase();
}, 120_000);

afterAll(async () => {
  await database?.stop();
});

async function queryAs(url: string, sql: string): Promise<pg.QueryResult> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(sql);
  } finally {
    await client.end();
  }
}

describe('job queue schema', () => {
  it('is owned by the migrator role', async () => {
    const result = await queryAs(
      database.adminUrl,
      `select pg_get_userbyid(nspowner) as owner from pg_namespace where nspname = '${JOBS_SCHEMA}'`,
    );
    expect(result.rows).toEqual([{ owner: 'billjack_migrator' }]);
  });

  it('can be installed again without changes', async () => {
    await expect(installJobsSchema(database.migratorUrl)).resolves.toBeUndefined();
  });

  it('forbids DDL in the job schema for the app role', async () => {
    await expect(
      queryAs(database.appUrl, `create table ${JOBS_SCHEMA}.probe (id int)`),
    ).rejects.toThrow(/permission denied/);
  });

  it('lets the app role run pg-boss without migrating', async () => {
    const boss = new PgBoss({
      connectionString: database.appUrl,
      schema: JOBS_SCHEMA,
      migrate: false,
      supervise: false,
      schedule: false,
      registerInstance: false,
      openTelemetry: { enabled: false },
    });
    const errors: unknown[] = [];
    boss.on('error', (error) => errors.push(error));
    await boss.start();
    try {
      await boss.createQueue('probe.queue');
      const id = await boss.send('probe.queue', { value: 1 });
      const [job] = await boss.fetch<{ value: number }>('probe.queue');
      expect(job?.id).toBe(id);
      expect(job?.data).toEqual({ value: 1 });
      await boss.complete('probe.queue', id ?? '');
    } finally {
      await boss.stop({ graceful: false });
    }
    expect(errors).toEqual([]);
  });
});
