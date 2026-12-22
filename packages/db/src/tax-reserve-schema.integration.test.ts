// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the tax reserve – settings and prepayment notices are
// append-only (migration tax_reserve_guards), their checks hold also with NULL, workspaces never
// mix – and the data migration tax_reserve_category adds the start category "Einkommensteuer /
// Vorauszahlung (privat)" to workspaces that existed before, once, without touching a category of
// the same name the user made herself.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase } from './client.ts';
import { uuidv7 } from './id.ts';
import { MIGRATIONS_FOLDER, runMigrations } from './migrate.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;
let owner: pg.Client;

// A: start categories as the seeding wrote them. B: also an own category of the same name.
// C: no categories at all.
const workspaceA = uuidv7();
const workspaceB = uuidv7();
const workspaceC = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const NOT_NULL_VIOLATION = '23502';
const NO_PRIVILEGE = '42501';
const KEY = 'income_tax_prepayment';
const NAME = 'Einkommensteuer / Vorauszahlung (privat)';

interface Journal {
  entries: Array<{ tag: string }>;
}

/** The migrations up to (without) the one whose tag ends in `suffix`, in a folder of their own. */
function migrationsBefore(suffix: string): { folder: string; remove: () => void } {
  const folder = mkdtempSync(path.join(tmpdir(), 'billjack-migrations-'));
  cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
  const journalPath = path.join(folder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as Journal;
  const index = journal.entries.findIndex((entry) => entry.tag.endsWith(suffix));
  if (index < 0) throw new Error(`No migration ending in ${suffix}`);
  journal.entries = journal.entries.slice(0, index);
  writeFileSync(journalPath, JSON.stringify(journal));
  return { folder, remove: () => rmSync(folder, { recursive: true, force: true }) };
}

async function inWorkspace<T>(workspaceId: string, run: (client: pg.Client) => Promise<T>) {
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

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query<Record<string, unknown>>(sql, values));

async function insertCategory(
  workspaceId: string,
  values: { key: string | null; name: string; direction: string; position: string | null },
  sort: number,
) {
  await run(
    workspaceId,
    `insert into categories (id, workspace_id, key, name, group_key, direction, euer_position,
       is_system, sort)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      uuidv7(),
      workspaceId,
      values.key,
      values.name,
      values.direction === 'expense' ? 'other' : 'private',
      values.direction,
      values.position,
      values.key !== null,
      sort,
    ],
  );
}

const insertSetting = (workspaceId: string, enabled: boolean | null, rateBp: number | null) =>
  run(
    workspaceId,
    `insert into tax_reserve_settings (id, workspace_id, enabled, rate_bp, valid_from)
     values ($1, $2, $3, $4, '2027-03-01') returning id`,
    [uuidv7(), workspaceId, enabled, rateBp],
  );

const insertNotice = (
  workspaceId: string,
  year: number,
  quarters: readonly (number | null)[] = [120_000, 120_000, 120_000, 120_000],
) =>
  run(
    workspaceId,
    `insert into tax_prepayment_notices
       (id, workspace_id, tax_year, q1_cents, q2_cents, q3_cents, q4_cents, notice_date)
     values ($1, $2, $3, $4, $5, $6, $7, '2027-02-14') returning id`,
    [uuidv7(), workspaceId, year, ...quarters],
  );

const categoriesOf = async (workspaceId: string) =>
  (
    await run(
      workspaceId,
      `select key, name, direction, euer_position, is_system, allows_direct, sort
         from categories where workspace_id = $1 order by sort`,
      [workspaceId],
    )
  ).rows;

beforeAll(async () => {
  database = await startTestDatabase({ migrate: false });
  const older = migrationsBefore('_tax_reserve');
  try {
    const handle = createDatabase(database.migratorUrl);
    try {
      await migrate(handle.db, { migrationsFolder: older.folder });
    } finally {
      await handle.close();
    }
  } finally {
    older.remove();
  }
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  owner = new pg.Client({ connectionString: database.migratorUrl });
  await owner.connect();
  for (const [id, name] of [
    [workspaceA, 'Nordlicht Webstudio'],
    [workspaceB, 'Fjordblick Design'],
    [workspaceC, 'Leuchtturm Text'],
  ] as const) {
    await app.query('insert into workspaces (id, name) values ($1, $2)', [id, name]);
  }
  for (const workspaceId of [workspaceA, workspaceB]) {
    await insertCategory(
      workspaceId,
      {
        key: 'other_expenses',
        name: 'Sonstige Betriebsausgaben',
        direction: 'expense',
        position: 'euer.ba.uebrige',
      },
      270,
    );
    await insertCategory(
      workspaceId,
      {
        key: 'private_withdrawal',
        name: 'Privatentnahme (auch private Steuern)',
        direction: 'private_withdrawal',
        position: 'euer.privat.entnahmen',
      },
      280,
    );
  }
  // The user of B made one herself, with other spelling – as an expense, by mistake.
  await insertCategory(
    workspaceB,
    {
      key: null,
      name: '  einkommensteuer / VORAUSZAHLUNG (privat) ',
      direction: 'expense',
      position: 'euer.ba.uebrige',
    },
    400,
  );
  await runMigrations(database.migratorUrl);
}, 180_000);

afterAll(async () => {
  await app?.end();
  await owner?.end();
  await database?.stop();
});

describe('migration tax_reserve_category: workspaces that existed before', () => {
  it('R-FRIST-02: adds the private start category next to "Privatentnahme"', async () => {
    const rows = await categoriesOf(workspaceA);
    expect(rows.map((row) => row['key'])).toEqual(['other_expenses', 'private_withdrawal', KEY]);
    expect(rows[2]).toEqual({
      key: KEY,
      name: NAME,
      direction: 'private_withdrawal',
      euer_position: 'euer.privat.entnahmen',
      is_system: true,
      allows_direct: true,
      sort: 285,
    });
  });

  it('gives the row a UUIDv7', async () => {
    const { rows } = await run(workspaceA, 'select id from categories where key = $1', [KEY]);
    expect(String(rows[0]?.['id'])).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/);
  });

  it('adds no duplicate where a category of the same name exists, and leaves that one alone', async () => {
    const rows = await categoriesOf(workspaceB);
    expect(rows.filter((row) => row['key'] === KEY)).toEqual([]);
    expect(rows.find((row) => row['key'] === null)).toMatchObject({
      name: '  einkommensteuer / VORAUSZAHLUNG (privat) ',
      direction: 'expense',
      is_system: false,
    });
  });

  it('adds the category also to a workspace without categories', async () => {
    const rows = await categoriesOf(workspaceC);
    expect(rows).toEqual([expect.objectContaining({ key: KEY, sort: 285 })]);
  });

  it('is idempotent: running it again adds nothing', async () => {
    const statement = readFileSync(
      path.join(
        MIGRATIONS_FOLDER,
        // Found by its name: the number of the migration can shift.
        readdirSync(MIGRATIONS_FOLDER).find((name) => name.endsWith('_tax_reserve_category.sql')) ??
          'tax_reserve_category.sql',
      ),
      'utf8',
    );
    await owner.query(statement);
    for (const workspaceId of [workspaceA, workspaceB, workspaceC]) {
      const { rows } = await run(
        workspaceId,
        'select count(*)::int as n from categories where key = $1',
        [KEY],
      );
      expect(rows[0]?.['n']).toBe(workspaceId === workspaceB ? 0 : 1);
    }
  });
});

describe('tax_reserve_settings', () => {
  it('R-RES-01: takes a switch with a rate, or off without one', async () => {
    await insertSetting(workspaceA, true, 3000);
    await insertSetting(workspaceA, false, null);
    await insertSetting(workspaceA, false, 0);
    await insertSetting(workspaceA, true, 10_000);
  });

  it('R-RES-01: refuses a switch that is on without a rate', async () => {
    await expect(insertSetting(workspaceA, true, null)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'tax_reserve_settings_enabled_check',
    });
  });

  it.each([-1, 10_001])('R-RES-01: refuses the rate %i', async (rate) => {
    await expect(insertSetting(workspaceA, true, rate)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'tax_reserve_settings_rate_check',
    });
  });

  it('refuses a switch that is NULL', async () => {
    await expect(insertSetting(workspaceA, null, 3000)).rejects.toMatchObject({
      code: NOT_NULL_VIOLATION,
    });
  });

  it('is append-only: the app may neither change nor delete a row', async () => {
    await expect(
      run(workspaceA, 'update tax_reserve_settings set rate_bp = 2500'),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(run(workspaceA, 'delete from tax_reserve_settings')).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
  });

  it('is append-only even for the owner of the table (trigger)', async () => {
    await expect(
      owner.query('update tax_reserve_settings set rate_bp = 2500'),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(owner.query('delete from tax_reserve_settings')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(owner.query('truncate tax_reserve_settings')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });

  it('shows a workspace only its own rows and takes none for another one', async () => {
    const { rows } = await run(workspaceB, 'select count(*)::int as n from tax_reserve_settings');
    expect(rows[0]?.['n']).toBe(0);
    await expect(
      run(
        workspaceB,
        `insert into tax_reserve_settings (id, workspace_id, enabled, rate_bp, valid_from)
         values ($1, $2, true, 3000, '2027-03-01')`,
        [uuidv7(), workspaceA],
      ),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
  });
});

describe('tax_prepayment_notices', () => {
  it('R-FRIST-02: takes four amounts, zero included, and several notices of one year', async () => {
    await insertNotice(workspaceA, 2027);
    await insertNotice(workspaceA, 2027, [0, 0, 150_000, 150_000]);
  });

  it.each([2019, 2101])('refuses the year %i', async (year) => {
    await expect(insertNotice(workspaceA, year)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'tax_prepayment_notices_year_check',
    });
  });

  it.each([0, 1, 2, 3])('refuses a negative amount in quarter %i', async (index) => {
    const quarters = [100, 100, 100, 100];
    quarters[index] = -1;
    await expect(insertNotice(workspaceA, 2027, quarters)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
      constraint: 'tax_prepayment_notices_amounts_check',
    });
  });

  it('refuses an amount that is NULL', async () => {
    await expect(insertNotice(workspaceA, 2027, [100, null, 100, 100])).rejects.toMatchObject({
      code: NOT_NULL_VIOLATION,
    });
  });

  it('is append-only: neither the app nor the owner may change or delete a notice', async () => {
    await expect(
      run(workspaceA, 'update tax_prepayment_notices set q1_cents = 0'),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(run(workspaceA, 'delete from tax_prepayment_notices')).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
    await expect(
      owner.query('update tax_prepayment_notices set q1_cents = 0'),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(owner.query('delete from tax_prepayment_notices')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(owner.query('truncate tax_prepayment_notices')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });

  it('shows a workspace only its own notices', async () => {
    const { rows } = await run(workspaceB, 'select count(*)::int as n from tax_prepayment_notices');
    expect(rows[0]?.['n']).toBe(0);
  });
});
