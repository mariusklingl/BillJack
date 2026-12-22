// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for EÜR snapshots (migration reports_guards) – a snapshot exists only for a locked
// year, its PDF belongs to the same workspace, it is never changed or deleted (R-EUR-07,
// R-GOBD-01), one per year, and workspaces never mix.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';
const NOT_NULL_VIOLATION = '23502';
const NO_PRIVILEGE = '42501';
const SHA = 'b'.repeat(64);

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
  inWorkspace(workspaceId, (c) => c.query<{ id: string }>(sql, values));

async function insertFile(workspaceId: string, mime = 'application/pdf'): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 1200, $4, $5, 'euer.pdf')`,
    [id, workspaceId, SHA, mime, `test/${id}`],
  );
  return id;
}

const lockYear = (workspaceId: string, year: number) =>
  run(workspaceId, 'insert into period_locks (workspace_id, tax_year) values ($1, $2)', [
    workspaceId,
    year,
  ]);

interface SnapshotInput {
  readonly year: number;
  readonly pdfFileId: string;
  readonly payload?: string;
  readonly sha?: string | null;
  readonly retainUntil?: string;
  readonly note?: string | null;
}

async function insertSnapshot(workspaceId: string, input: SnapshotInput): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into euer_snapshots
       (id, workspace_id, tax_year, generated_at, payload, payload_sha256, pdf_file_id,
        retain_until, note)
     values ($1, $2, $3, now(), $4::jsonb, $5, $6, $7, $8)`,
    [
      id,
      workspaceId,
      input.year,
      input.payload ?? '{"version":1}',
      input.sha === undefined ? SHA : input.sha,
      input.pdfFileId,
      input.retainUntil ?? `${String(input.year + 11)}-12-31`,
      input.note ?? null,
    ],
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
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('a snapshot belongs to a locked year (R-EUR-07)', () => {
  it('R-EUR-07: without a year lock there is no snapshot', async () => {
    const pdf = await insertFile(workspaceA);
    await expect(insertSnapshot(workspaceA, { year: 2024, pdfFileId: pdf })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await lockYear(workspaceA, 2024);
    await insertSnapshot(workspaceA, { year: 2024, pdfFileId: pdf });
  });

  it('the lock of another workspace does not count', async () => {
    await lockYear(workspaceB, 2023);
    const pdf = await insertFile(workspaceA);
    await expect(insertSnapshot(workspaceA, { year: 2023, pdfFileId: pdf })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });

  it('one snapshot per year and workspace', async () => {
    await lockYear(workspaceA, 2022);
    await insertSnapshot(workspaceA, { year: 2022, pdfFileId: await insertFile(workspaceA) });
    await expect(
      insertSnapshot(workspaceA, { year: 2022, pdfFileId: await insertFile(workspaceA) }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('the PDF must be a PDF of the same workspace', async () => {
    await lockYear(workspaceA, 2021);
    const foreign = await insertFile(workspaceB);
    await expect(
      insertSnapshot(workspaceA, { year: 2021, pdfFileId: foreign }),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|23503)$/) as unknown });
    const png = await insertFile(workspaceA, 'image/png');
    await expect(insertSnapshot(workspaceA, { year: 2021, pdfFileId: png })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });
});

describe('a snapshot is a record (R-GOBD-01)', () => {
  it('R-EUR-07: a snapshot cannot be updated or deleted, also not by the owner of the table', async () => {
    await lockYear(workspaceA, 2020);
    const id = await insertSnapshot(workspaceA, {
      year: 2020,
      pdfFileId: await insertFile(workspaceA),
    });
    await expect(
      run(workspaceA, 'update euer_snapshots set note = $2 where id = $1', [id, 'geändert']),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    await expect(
      run(workspaceA, 'delete from euer_snapshots where id = $1', [id]),
    ).rejects.toMatchObject({ code: NO_PRIVILEGE });
    const admin = new pg.Client({ connectionString: database.migratorUrl });
    await admin.connect();
    try {
      await expect(
        admin.query(`update euer_snapshots set payload = '{"version":2}' where id = $1`, [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(
        admin.query('delete from euer_snapshots where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(admin.query('truncate euer_snapshots')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await admin.end();
    }
  });
});

describe('checks', () => {
  it('payload is an object, the hash is SHA-256 in hex and present', async () => {
    await lockYear(workspaceA, 2019);
    const pdf = await insertFile(workspaceA);
    await expect(
      insertSnapshot(workspaceA, { year: 2019, pdfFileId: pdf, payload: '[1]' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertSnapshot(workspaceA, { year: 2019, pdfFileId: pdf, sha: 'ABC' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertSnapshot(workspaceA, { year: 2019, pdfFileId: pdf, sha: null }),
    ).rejects.toMatchObject({ code: NOT_NULL_VIOLATION });
  });

  it('R-GOBD-04: kept at least ten years after the end of the year', async () => {
    await lockYear(workspaceA, 2018);
    const pdf = await insertFile(workspaceA);
    await expect(
      insertSnapshot(workspaceA, { year: 2018, pdfFileId: pdf, retainUntil: '2028-12-30' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await insertSnapshot(workspaceA, { year: 2018, pdfFileId: pdf, retainUntil: '2028-12-31' });
  });

  it('a note is null or a text of 1–1000 characters', async () => {
    await lockYear(workspaceA, 2017);
    const pdf = await insertFile(workspaceA);
    await expect(
      insertSnapshot(workspaceA, { year: 2017, pdfFileId: pdf, note: '' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await insertSnapshot(workspaceA, { year: 2017, pdfFileId: pdf, note: null });
  });
});

describe('workspaces never mix', () => {
  it('a workspace sees only its own snapshots', async () => {
    await lockYear(workspaceB, 2016);
    await insertSnapshot(workspaceB, { year: 2016, pdfFileId: await insertFile(workspaceB) });
    const seen = await run(workspaceA, 'select id from euer_snapshots where tax_year = 2016');
    expect(seen.rows).toEqual([]);
    await expect(
      run(
        workspaceA,
        `insert into euer_snapshots (id, workspace_id, tax_year, generated_at, payload,
           payload_sha256, pdf_file_id, retain_until)
         values ($1, $2, 2016, now(), '{}'::jsonb, $3, $4, '2030-12-31')`,
        [uuidv7(), workspaceB, SHA, uuidv7()],
      ),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(42501|BJ001)$/) as unknown });
  });
});
