// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the AI module – the key comes complete or not at all, the agreement to the
// transfer of data has address and time, a recorded call never changes and is never deleted, a
// suggestion keeps its proposal and is decided once, and one workspace never reaches another
// one's settings, calls or suggestions. Every "both or neither" rule is tested with NULL, too.
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const userA = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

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
  inWorkspace(workspaceId, (c) => c.query(sql, values));

async function insertSettings(
  workspaceId: string,
  columns: Record<string, unknown> = {},
): Promise<string> {
  const id = uuidv7();
  const values: Record<string, unknown> = {
    id,
    workspace_id: workspaceId,
    model: 'claude-opus-5-5',
    monthly_call_limit: 200,
    ...columns,
  };
  const names = Object.keys(values);
  await run(
    workspaceId,
    `insert into ai_settings (${names.join(', ')})
     values (${names.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
    Object.values(values),
  );
  return id;
}

async function insertCall(
  workspaceId: string,
  columns: Record<string, unknown> = {},
): Promise<string> {
  const id = uuidv7();
  const values: Record<string, unknown> = {
    id,
    workspace_id: workspaceId,
    purpose: 'receipt_extraction',
    provider: 'anthropic',
    model: 'claude-opus-5-5',
    subject_type: 'receipt',
    subject_id: uuidv7(),
    status: 'ok',
    input_tokens: 1200,
    output_tokens: 300,
    duration_ms: 4200,
    occurred_at: new Date('2027-03-04T10:00:00Z'),
    ...columns,
  };
  const names = Object.keys(values);
  await run(
    workspaceId,
    `insert into ai_calls (${names.join(', ')})
     values (${names.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
    Object.values(values),
  );
  return id;
}

const PROPOSAL = JSON.stringify({
  kind: 'category',
  categoryId: '01939f6e-0000-7000-8000-000000000001',
});

async function insertSuggestion(
  workspaceId: string,
  columns: Record<string, unknown> = {},
): Promise<string> {
  const id = uuidv7();
  const values: Record<string, unknown> = {
    id,
    workspace_id: workspaceId,
    capability: 'categorization',
    source: 'model:claude-opus-5-5',
    subject_type: 'transaction',
    subject_id: uuidv7(),
    proposal: PROPOSAL,
    confidence: 'likely',
    ...columns,
  };
  const names = Object.keys(values);
  await run(
    workspaceId,
    `insert into ai_suggestions (${names.join(', ')})
     values (${names.map((_, index) => `$${String(index + 1)}`).join(', ')})`,
    Object.values(values),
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
  await app.query('insert into users (id, email, name) values ($1, $2, $3)', [
    userA,
    'owner@billjack.example',
    'Jana Petersen',
  ]);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('ai_settings', () => {
  it('holds one row per workspace', async () => {
    await insertSettings(workspaceA);
    await expect(insertSettings(workspaceA)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('takes the key complete or not at all – also with NULL in a single field', async () => {
    const complete = { api_key_enc: 'bj1.sealed', api_key_key_version: 1, api_key_last4: 'x9Q2' };
    for (const missing of Object.keys(complete)) {
      const columns = { ...complete, [missing]: null };
      await expect(insertSettings(workspaceB, columns)).rejects.toMatchObject({
        code: CHECK_VIOLATION,
      });
    }
    await expect(
      insertSettings(workspaceB, { ...complete, api_key_last4: 'x9' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertSettings(workspaceB, { ...complete, api_key_enc: '' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const id = await insertSettings(workspaceB, complete);
    await run(workspaceB, 'delete from ai_settings where id = $1', [id]);
  });

  it('takes the agreement with address and time, or neither – also with NULL', async () => {
    await expect(
      insertSettings(workspaceB, { consent_target: 'default', consent_given_at: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertSettings(workspaceB, { consent_target: null, consent_given_at: new Date() }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insertSettings(workspaceB, { consent_given_by: userA })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    const id = await insertSettings(workspaceB, {
      consent_target: 'default',
      consent_given_at: new Date(),
      consent_given_by: userA,
    });
    await run(workspaceB, 'delete from ai_settings where id = $1', [id]);
  });

  it('refuses unknown models, capabilities, plain-text addresses and limits out of range', async () => {
    for (const columns of [
      { model: 'claude-unknown' },
      { enabled_capabilities: ['receipt_extraction', 'everything'] },
      { enabled_capabilities: ['receipt_extraction', null] },
      { base_url: 'http://gateway.billjack.example' },
      { base_url: 'https://user@gateway.billjack.example' },
      { base_url: 'https://gateway.billjack.example/v1\n' },
      { monthly_call_limit: -1 },
      { monthly_call_limit: 100_001 },
    ]) {
      await expect(insertSettings(workspaceB, columns)).rejects.toMatchObject({
        code: CHECK_VIOLATION,
      });
    }
  });

  it('never moves to another workspace', async () => {
    await expect(
      run(workspaceA, 'update ai_settings set workspace_id = $1', [workspaceB]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('is invisible to another workspace', async () => {
    const { rows } = await run(workspaceB, 'select id from ai_settings');
    expect(rows).toEqual([]);
  });
});

describe('ai_calls', () => {
  it('never changes and is never deleted', async () => {
    const id = await insertCall(workspaceA);
    await expect(
      run(
        workspaceA,
        "update ai_calls set status = 'failed', failure_kind = 'timeout' where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(run(workspaceA, 'delete from ai_calls where id = $1', [id])).rejects.toMatchObject(
      { code: IMMUTABLE },
    );
    // Even the owner of the tables (migrations) cannot empty or change the record.
    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(
        owner.query('update ai_calls set input_tokens = 0 where id = $1', [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
      await expect(owner.query('truncate ai_calls cascade')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
      await expect(owner.query('truncate ai_suggestions')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await owner.end();
    }
  });

  it('has a failure kind exactly when it failed – also with NULL', async () => {
    await expect(insertCall(workspaceA, { status: 'failed' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertCall(workspaceA, { failure_kind: 'timeout' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(
      insertCall(workspaceA, { status: 'failed', failure_kind: 'nonsense' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      insertCall(workspaceA, { status: 'failed', failure_kind: 'timeout' }),
    ).resolves.toBeTruthy();
  });

  it('has subject type and ID together, or neither – also with NULL', async () => {
    await expect(insertCall(workspaceA, { subject_type: null })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertCall(workspaceA, { subject_id: null })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(
      insertCall(workspaceA, { purpose: 'connection_test', subject_type: null, subject_id: null }),
    ).resolves.toBeTruthy();
  });

  it('refuses negative counts and unknown purposes', async () => {
    for (const columns of [
      { input_tokens: -1 },
      { output_tokens: -1 },
      { duration_ms: -1 },
      { purpose: 'anything' },
      { status: 'unknown' },
    ]) {
      await expect(insertCall(workspaceA, columns)).rejects.toMatchObject({
        code: CHECK_VIOLATION,
      });
    }
  });
});

describe('ai_suggestions', () => {
  it('starts open and keeps its proposal', async () => {
    await expect(
      insertSuggestion(workspaceA, {
        status: 'accepted',
        decided_at: new Date(),
        decided_by: userA,
      }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const id = await insertSuggestion(workspaceA);
    await expect(
      run(workspaceA, `update ai_suggestions set proposal = '{"kind":"category"}' where id = $1`, [
        id,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, "update ai_suggestions set reason = 'Anders' where id = $1", [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('is decided once and never deleted', async () => {
    const id = await insertSuggestion(workspaceA);
    await run(
      workspaceA,
      "update ai_suggestions set status = 'accepted', decided_at = now(), decided_by = $2 where id = $1",
      [id, userA],
    );
    await expect(
      run(
        workspaceA,
        "update ai_suggestions set status = 'rejected', decided_at = now(), decided_by = $2 where id = $1",
        [id, userA],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, 'delete from ai_suggestions where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('has what belongs to its state – also with NULL', async () => {
    const id = await insertSuggestion(workspaceA);
    // accepted without a person, or without a time
    await expect(
      run(
        workspaceA,
        "update ai_suggestions set status = 'accepted', decided_at = now() where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        "update ai_suggestions set status = 'rejected', decided_by = $2 where id = $1",
        [id, userA],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // superseded has a time but no person
    await expect(
      run(
        workspaceA,
        "update ai_suggestions set status = 'superseded', decided_at = now(), decided_by = $2 where id = $1",
        [id, userA],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      "update ai_suggestions set status = 'superseded', decided_at = now() where id = $1",
      [id],
    );
  });

  it('holds at most one open suggestion per capability and subject', async () => {
    const subject = uuidv7();
    await insertSuggestion(workspaceA, { subject_id: subject });
    await expect(insertSuggestion(workspaceA, { subject_id: subject })).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await expect(
      insertSuggestion(workspaceA, { subject_id: subject, capability: 'match_assist' }),
    ).resolves.toBeTruthy();
  });

  it('has subject type and ID together, or neither – also with NULL', async () => {
    await expect(insertSuggestion(workspaceA, { subject_type: null })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertSuggestion(workspaceA, { subject_id: null })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(
      insertSuggestion(workspaceA, {
        capability: 'text_draft',
        subject_type: null,
        subject_id: null,
        proposal: JSON.stringify({ kind: 'text', subject: 'Rechnung', body: 'Hallo' }),
      }),
    ).resolves.toBeTruthy();
  });

  it('refuses a bad source, a non-object proposal and a reason with a line break', async () => {
    for (const columns of [
      { source: 'model:' },
      { source: 'gpt' },
      { proposal: '[]' },
      { reason: 'erste Zeile\nzweite Zeile' },
      { reason: '' },
      { confidence: 'sure' },
    ]) {
      await expect(insertSuggestion(workspaceA, columns)).rejects.toMatchObject({
        code: CHECK_VIOLATION,
      });
    }
  });

  it('refuses a call of another workspace', async () => {
    const foreignCall = await insertCall(workspaceB);
    await expect(insertSuggestion(workspaceA, { call_id: foreignCall })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    const ownCall = await insertCall(workspaceA);
    await expect(insertSuggestion(workspaceA, { call_id: ownCall })).resolves.toBeTruthy();
  });

  it('is invisible to another workspace', async () => {
    const { rows } = await run(workspaceB, 'select id from ai_suggestions');
    expect(rows).toEqual([]);
  });
});
