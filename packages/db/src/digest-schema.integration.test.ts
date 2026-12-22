// Integration test against a real PostgreSQL (Testcontainers): what the database itself guarantees
// for the brief into one's own mailbox (migration digest_guards) – a setting belongs to one member
// of one workspace for good and is never deleted, a brief is recorded once per person and period,
// a sent or skipped one stays as it is, a failed one may be tried again – one attempt at a time,
// never beyond the limit – failure and counts fit the status (also with NULL), workspaces never
// mix. Invented data only.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const member = uuidv7();
const memberB = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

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

async function insertSetting(
  workspaceId = workspaceA,
  userId = member,
  extra = '',
): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into digest_settings (id, workspace_id, user_id ${extra ? ', ' + extra.split('=')[0] : ''})
     values ($1, $2, $3 ${extra ? ', ' + extra.split('=')[1] : ''})`,
    [id, workspaceId, userId],
  );
  return id;
}

interface RunSpec {
  readonly workspaceId?: string;
  readonly userId?: string;
  readonly period?: string;
  readonly status?: string;
  readonly failure?: string | null;
  readonly points?: number | null;
  readonly attempts?: number;
}

let periodCounter = 1;

async function insertRun(spec: RunSpec = {}): Promise<string> {
  const id = uuidv7();
  const workspaceId = spec.workspaceId ?? workspaceA;
  const period = spec.period ?? `2027-${String(periodCounter++ % 12 || 12).padStart(2, '0')}`;
  const status = spec.status ?? 'sent';
  await run(
    workspaceId,
    `insert into digest_runs (id, workspace_id, user_id, period, status, failure, points, attempts, ran_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, now())`,
    [
      id,
      workspaceId,
      spec.userId ?? member,
      period,
      status,
      spec.failure === undefined ? (status === 'failed' ? 'delivery_failed' : null) : spec.failure,
      spec.points === undefined
        ? status === 'failed'
          ? null
          : status === 'sent'
            ? 4
            : 0
        : spec.points,
      spec.attempts ?? 1,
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
  await app.query(
    `insert into users (id, name, email) values ($1, 'Jana Petersen', 'jana@billjack.example'),
       ($2, 'Hauke Petersen', 'hauke@billjack.example')`,
    [member, memberB],
  );
  await app.query(
    `insert into workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'owner'), ($3, $4, 'owner')`,
    [workspaceA, member, workspaceB, memberB],
  );
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('digest_settings', () => {
  it('starts switched off, weekly on Monday, without amounts and without empty briefs', async () => {
    await insertSetting(workspaceA, member);
    const { rows } = await run(
      workspaceA,
      'select enabled, cadence, weekday, with_amounts, send_empty, last_probe_at from digest_settings',
    );
    expect(rows).toEqual([
      {
        enabled: false,
        cadence: 'weekly',
        weekday: 1,
        with_amounts: false,
        send_empty: false,
        last_probe_at: null,
      },
    ]);
  });

  it('keeps one setting per person and workspace', async () => {
    await expect(insertSetting(workspaceA, member)).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
  });

  it('refuses a person who is not a member of the workspace', async () => {
    await expect(insertSetting(workspaceA, memberB)).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('refuses a weekday outside 1 … 7 and an unknown cadence', async () => {
    await expect(
      run(
        workspaceB,
        'insert into digest_settings (id, workspace_id, user_id, weekday) values ($3, $1, $2, 8)',
        [workspaceB, memberB, uuidv7()],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceB,
        "insert into digest_settings (id, workspace_id, user_id, cadence) values ($3, $1, $2, 'daily')",
        [workspaceB, memberB, uuidv7()],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('lets the person change the switches, but never the person or the workspace', async () => {
    await run(
      workspaceA,
      "update digest_settings set enabled = true, cadence = 'monthly', weekday = 5, with_amounts = true where user_id = $1",
      [member],
    );
    await expect(
      run(workspaceA, 'update digest_settings set user_id = $1', [memberB]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, 'update digest_settings set workspace_id = $1', [workspaceB]),
    ).rejects.toMatchObject({ code: expect.stringMatching(/BJ001|42501|23503/) as unknown });
  });

  it('is never deleted or truncated', async () => {
    await expect(run(workspaceA, 'delete from digest_settings')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(run(workspaceA, 'truncate digest_settings')).rejects.toMatchObject({
      code: expect.stringMatching(/BJ001|42501/) as unknown,
    });
  });
});

describe('digest_runs', () => {
  it('records a brief once per person and period', async () => {
    await insertRun({ period: '2027-W10' });
    await expect(insertRun({ period: '2027-W10' })).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    // another workspace is another brief
    await insertRun({ workspaceId: workspaceB, userId: memberB, period: '2027-W10' });
  });

  it('refuses a period that is neither an ISO week nor a month', async () => {
    for (const period of ['2027-W00', '2027-W54', '2027-13', '2027-00', '27-W10', '2027-6']) {
      await expect(insertRun({ period }), period).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('refuses a person who is not a member of the workspace', async () => {
    await expect(insertRun({ userId: memberB, period: '2027-W11' })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });

  it('names a failure exactly when the run failed (also with NULL)', async () => {
    await expect(
      insertRun({ status: 'failed', failure: null, period: '2027-W12' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRun({ status: 'sent', failure: 'delivery_failed', period: '2027-W12' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRun({ status: 'failed', failure: 'kaputt', period: '2027-W12' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await insertRun({ status: 'failed', failure: 'mail_unavailable', period: '2027-W12' });
  });

  it('counts the items of a sent brief and none of a skipped one (also with NULL)', async () => {
    await expect(
      insertRun({ status: 'sent', points: null, period: '2027-W13' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRun({ status: 'skipped_empty', points: null, period: '2027-W13' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertRun({ status: 'skipped_empty', points: 2, period: '2027-W13' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insertRun({ points: -1, period: '2027-W13' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await insertRun({ status: 'sent', points: 0, period: '2027-W13' });
  });

  it('starts with the first attempt and stays within the limit', async () => {
    await expect(insertRun({ attempts: 2, period: '2027-W14' })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(insertRun({ attempts: 0, period: '2027-W14' })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    const id = await insertRun({ status: 'failed', period: '2027-W14' });
    for (const attempts of [2, 3]) {
      await run(workspaceA, 'update digest_runs set attempts = $2 where id = $1', [id, attempts]);
    }
    await expect(
      run(workspaceA, 'update digest_runs set attempts = 4 where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('keeps a sent or skipped brief as it is', async () => {
    const sent = await insertRun({ status: 'sent', period: '2027-W15' });
    const skipped = await insertRun({ status: 'skipped_empty', period: '2027-W16' });
    for (const id of [sent, skipped]) {
      await expect(
        run(
          workspaceA,
          "update digest_runs set status = 'sent', points = 9, attempts = 2 where id = $1",
          [id],
        ),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('lets a failed brief be tried again, one attempt at a time', async () => {
    const id = await insertRun({ status: 'failed', period: '2027-W17' });
    await expect(
      run(
        workspaceA,
        "update digest_runs set status = 'sent', failure = null, points = 3 where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await run(
      workspaceA,
      `update digest_runs set attempts = 2, status = 'failed', failure = 'mail_unavailable' where id = $1`,
      [id],
    );
    await run(
      workspaceA,
      `update digest_runs set attempts = 3, status = 'sent', failure = null, points = 3 where id = $1`,
      [id],
    );
    await expect(
      run(workspaceA, 'update digest_runs set attempts = 4 where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const { rows } = await run(
      workspaceA,
      'select status, attempts from digest_runs where id = $1',
      [id],
    );
    expect(rows).toEqual([{ status: 'sent', attempts: 3 }]);
  });

  it('never changes person, workspace or period of a run', async () => {
    const id = await insertRun({ status: 'failed', period: '2027-W18' });
    await expect(
      run(workspaceA, "update digest_runs set period = '2027-W19', attempts = 2 where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, 'update digest_runs set user_id = $2, attempts = 2 where id = $1', [
        id,
        memberB,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('is never deleted or truncated', async () => {
    await expect(run(workspaceA, 'delete from digest_runs')).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(run(workspaceA, 'truncate digest_runs')).rejects.toMatchObject({
      code: expect.stringMatching(/BJ001|42501/) as unknown,
    });
  });
});

describe('workspaces never mix', () => {
  it('shows each workspace only its own settings and runs, and refuses rows for another one', async () => {
    const own = await run(workspaceB, 'select count(*)::int as n from digest_runs');
    expect(own.rows).toEqual([{ n: 1 }]);
    const settings = await run(workspaceB, 'select count(*)::int as n from digest_settings');
    expect(settings.rows).toEqual([{ n: 0 }]);
    await expect(
      insertRun({ workspaceId: workspaceB, userId: memberB, period: '2027-W20' }),
    ).resolves.toBeTruthy();
    await expect(
      inWorkspace(workspaceB, (c) =>
        c.query(
          `insert into digest_runs (workspace_id, user_id, period, status, points, ran_at)
           values ($1, $2, '2027-W21', 'sent', 1, now())`,
          [workspaceA, member],
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });
});
