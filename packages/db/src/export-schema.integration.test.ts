// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the export and migration modules (migration
// export_and_import_guards) – a job moves forward only, a finished job keeps its result and is
// never deleted, a download address has all its parts or none, "downloaded" is set once, an
// import run is append-only, counts add up, checks hold also with NULL, workspaces never mix.
// Invented data only.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const owner = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const NO_PRIVILEGE = '42501';
const UNIQUE_VIOLATION = '23505';
const HASH = 'a'.repeat(64);

async function inWorkspace<T>(workspaceId: string, work: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await work(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query(sql, values));

async function storeFile(workspaceId = workspaceA): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 10, 'application/zip', $4, 'export.zip')`,
    [id, workspaceId, HASH, `k/${id}`],
  );
  return id;
}

// Each test job gets a year of its own: only one job per kind and year may be active at a time.
let yearCounter = 2001;

async function insertJob(
  spec: { kind?: string; year?: number | null; workspaceId?: string } = {},
): Promise<string> {
  const id = uuidv7();
  const workspaceId = spec.workspaceId ?? workspaceA;
  const kind = spec.kind ?? 'tax_year';
  const year = spec.year !== undefined ? spec.year : kind === 'full' ? null : yearCounter++;
  await run(
    workspaceId,
    `insert into export_jobs (id, workspace_id, kind, year, requested_by) values ($1, $2, $3, $4, $5)`,
    [id, workspaceId, kind, year, owner],
  );
  return id;
}

const finish = async (id: string, fileId: string): Promise<void> => {
  await run(
    workspaceA,
    `update export_jobs set status = 'running', started_at = now() where id = $1`,
    [id],
  );
  await run(
    workspaceA,
    `update export_jobs set status = 'done', finished_at = now(), expires_at = now() + interval '7 days',
       file_id = $2, size_bytes = 10, sha256 = $3, table_count = 3, row_count = 20, file_count = 2
     where id = $1`,
    [id, fileId, HASH],
  );
};

async function insertRun(spec: { counts?: [number, number, number, number]; kind?: string } = {}) {
  const [total, created, duplicate, invalid] = spec.counts ?? [3, 1, 1, 1];
  const id = uuidv7();
  await run(
    workspaceA,
    `insert into import_runs (id, workspace_id, kind, rows_total, created_count, duplicate_count, invalid_count)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [id, workspaceA, spec.kind ?? 'contacts', total, created, duplicate, invalid],
  );
  return id;
}

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  await app.query('insert into workspaces (id, name) values ($1, $2), ($3, $4)', [
    workspaceA,
    'Nordlicht Webstudio',
    workspaceB,
    'Petersen Ferienwohnung',
  ]);
  await app.query(
    `insert into users (id, name, email) values ($1, 'Jana Petersen', 'jana@billjack.example')`,
    [owner],
  );
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('export_jobs', () => {
  it('starts queued, without result and without a download address', async () => {
    const id = await insertJob();
    const { rows } = await run(
      workspaceA,
      'select status, file_id, ticket_hash from export_jobs where id = $1',
      [id],
    );
    expect(rows).toEqual([{ status: 'queued', file_id: null, ticket_hash: null }]);
  });

  it('a tax-year export needs a year, the full export has none – also with NULL', async () => {
    await expect(insertJob({ kind: 'tax_year', year: null })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertJob({ kind: 'tax_year', year: 1999 })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertJob({ kind: 'full', year: 2026 })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertJob({ kind: 'tax_year', year: 2026 })).resolves.toBeTypeOf('string');
  });

  it('done needs archive, hash, counts and retention; an unfinished job has none of them', async () => {
    const id = await insertJob();
    await run(workspaceA, `update export_jobs set status = 'running' where id = $1`, [id]);
    await expect(
      run(workspaceA, `update export_jobs set status = 'done', finished_at = now() where id = $1`, [
        id,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, `update export_jobs set size_bytes = 5 where id = $1`, [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await finish(id, await storeFile());
    const { rows } = await run(workspaceA, 'select status from export_jobs where id = $1', [id]);
    expect(rows).toEqual([{ status: 'done' }]);
  });

  it('failed names its failure, and only failed does', async () => {
    const id = await insertJob();
    await expect(
      run(workspaceA, `update export_jobs set status = 'failed' where id = $1`, [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, `update export_jobs set failure = 'build_failed' where id = $1`, [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      `update export_jobs set status = 'failed', failure = 'build_failed' where id = $1`,
      [id],
    );
  });

  it('the status only moves forward; a finished job cannot change', async () => {
    const id = await insertJob();
    await expect(
      run(workspaceA, `update export_jobs set status = 'done' where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await finish(id, await storeFile());
    await expect(
      run(workspaceA, `update export_jobs set status = 'running' where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, `update export_jobs set size_bytes = 11 where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, `update export_jobs set kind = 'tax_year', year = 2026 where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('a download address has all parts or none; an unfinished or failed job gets none', async () => {
    const id = await insertJob();
    await expect(
      run(workspaceA, `update export_jobs set ticket_hash = $2 where id = $1`, [id, HASH]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await finish(id, await storeFile());
    await expect(
      run(workspaceA, `update export_jobs set ticket_hash = $2 where id = $1`, [id, HASH]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      `update export_jobs set ticket_hash = $2, ticket_session_id = $3,
         ticket_expires_at = now() + interval '2 minutes' where id = $1`,
      [id, HASH, uuidv7()],
    );
    const failed = await insertJob();
    await run(
      workspaceA,
      `update export_jobs set status = 'failed', failure = 'too_large' where id = $1`,
      [failed],
    );
    await expect(
      run(
        workspaceA,
        `update export_jobs set ticket_hash = $2, ticket_session_id = $3,
           ticket_expires_at = now() where id = $1`,
        [failed, HASH, uuidv7()],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('"downloaded" is set once', async () => {
    const id = await insertJob();
    await finish(id, await storeFile());
    await run(workspaceA, `update export_jobs set downloaded_at = now() where id = $1`, [id]);
    await expect(
      run(
        workspaceA,
        `update export_jobs set downloaded_at = now() + interval '1 minute' where id = $1`,
        [id],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, `update export_jobs set downloaded_at = null where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('a job is never deleted or truncated', async () => {
    const id = await insertJob();
    await expect(
      run(workspaceA, 'delete from export_jobs where id = $1', [id]),
    ).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
    await expect(run(workspaceA, 'truncate export_jobs')).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
  });

  it('at most one job per kind and year is queued or running', async () => {
    await insertJob({ kind: 'tax_year', year: 2031 });
    await expect(insertJob({ kind: 'tax_year', year: 2031 })).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await expect(insertJob({ kind: 'tax_year', year: 2032 })).resolves.toBeTypeOf('string');
    const first = await insertJob({ kind: 'full', workspaceId: workspaceB });
    await expect(insertJob({ kind: 'full', workspaceId: workspaceB })).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    // A finished job makes room for the next.
    await run(
      workspaceB,
      `update export_jobs set status = 'failed', failure = 'build_failed' where id = $1`,
      [first],
    );
    await expect(insertJob({ kind: 'full', workspaceId: workspaceB })).resolves.toBeTypeOf(
      'string',
    );
  });

  it('workspaces never mix', async () => {
    const id = await insertJob({ kind: 'tax_year', year: 2040 });
    const { rows } = await run(workspaceB, 'select id from export_jobs where id = $1', [id]);
    expect(rows).toEqual([]);
    await expect(
      run(workspaceB, `insert into export_jobs (id, workspace_id, kind) values ($1, $2, 'full')`, [
        uuidv7(),
        workspaceA,
      ]),
    ).rejects.toThrow();
  });
});

describe('import_runs', () => {
  it('records the counts, which have to add up', async () => {
    await expect(insertRun()).resolves.toBeTypeOf('string');
    await expect(insertRun({ counts: [3, 1, 1, 0] })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertRun({ counts: [1, -1, 2, 0] })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });

  it('knows only the four kinds', async () => {
    await expect(insertRun({ kind: 'legacy_invoice', counts: [1, 1, 0, 0] })).resolves.toBeTypeOf(
      'string',
    );
    await expect(insertRun({ kind: 'bank_lines' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });

  it('is append-only: no update, no delete, no truncate', async () => {
    const id = await insertRun();
    await expect(
      run(workspaceA, 'update import_runs set rows_total = 9 where id = $1', [id]),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      run(workspaceA, 'delete from import_runs where id = $1', [id]),
    ).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
    await expect(run(workspaceA, 'truncate import_runs')).rejects.toMatchObject({
      code: NO_PRIVILEGE,
    });
  });

  it('workspaces never mix', async () => {
    await insertRun();
    const { rows } = await run(workspaceB, 'select id from import_runs');
    expect(rows).toEqual([]);
  });
});
