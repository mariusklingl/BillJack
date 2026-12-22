// The write-off limit of the company profile (R-ZUO-04): default 1,00 €, between 0 and 50,00 €.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;
const workspaceId = uuidv7();

async function inWorkspace<T>(run: (client: pg.Client) => Promise<T>): Promise<T> {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await run(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2)', [
    workspaceId,
    'Nordlicht Webstudio',
  ]);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('company_profile.writeoff_limit_cents', () => {
  it('R-ZUO-04: starts at 100 cents', async () => {
    const { rows } = await inWorkspace((client) =>
      client.query<{ writeoff_limit_cents: number }>(
        'insert into company_profile (workspace_id) values ($1) returning writeoff_limit_cents',
        [workspaceId],
      ),
    );
    expect(rows[0]?.writeoff_limit_cents).toBe(100);
  });

  it.each([0, 500, 5000])('R-ZUO-04: accepts %i cents', async (cents) => {
    await inWorkspace((client) =>
      client.query('update company_profile set writeoff_limit_cents = $2 where workspace_id = $1', [
        workspaceId,
        cents,
      ]),
    );
  });

  it.each([-1, 5001])('R-ZUO-04: refuses %i cents', async (cents) => {
    await expect(
      inWorkspace((client) =>
        client.query(
          'update company_profile set writeoff_limit_cents = $2 where workspace_id = $1',
          [workspaceId, cents],
        ),
      ),
    ).rejects.toMatchObject({ constraint: 'company_profile_writeoff_limit_check' });
  });

  it('R-ZUO-04: refuses NULL', async () => {
    await expect(
      inWorkspace((client) =>
        client.query(
          'update company_profile set writeoff_limit_cents = null where workspace_id = $1',
          [workspaceId],
        ),
      ),
    ).rejects.toMatchObject({ code: '23502' });
  });
});
