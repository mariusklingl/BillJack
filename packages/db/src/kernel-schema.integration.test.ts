// Integration test against a real PostgreSQL (Testcontainers).
// Proves the database-side guarantees of the kernel tables: workspace isolation by
// row-level security (docs/security.md §4) and immutability by triggers (§7).
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const SHA = 'a'.repeat(64);

/** Runs statements as the app role inside one transaction bound to a workspace. */
async function inWorkspace<T>(
  workspaceId: string | null,
  run: (client: pg.Client) => Promise<T>,
  scope?: 'system',
): Promise<T> {
  await app.query('begin');
  try {
    if (workspaceId) {
      await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    }
    if (scope) await app.query("select set_config('app.scope', $1, true)", [scope]);
    const result = await run(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const insertFile = (client: pg.Client, workspaceId: string) =>
  client.query(
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 10, 'application/pdf', $4, 'beleg.pdf') returning id`,
    [uuidv7(), workspaceId, SHA, uuidv7()],
  );

const insertEvent = (client: pg.Client, workspaceId: string) =>
  client.query(
    `insert into outbox_events
       (id, workspace_id, type, version, payload, occurred_at, actor_kind, actor_label,
        entity_type, entity_id, summary)
     values ($1, $2, 'probe.created', 1, '{}', now(), 'job', 'test', 'probe', $3, 'Probe angelegt')
     returning id`,
    [uuidv7(), workspaceId, uuidv7()],
  );

beforeAll(async () => {
  database = await startTestDatabase();
  app = new pg.Client({ connectionString: database.appUrl });
  await app.connect();
  // Workspaces are identity data without row-level security.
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

describe('uuidv7', () => {
  it('produces version 7 UUIDs that sort by time', () => {
    const early = uuidv7(1_700_000_000_000);
    const late = uuidv7(1_800_000_000_000);
    expect(early).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(early < late).toBe(true);
  });
});

describe('workspace isolation (row-level security)', () => {
  it('shows a workspace only its own rows', async () => {
    await inWorkspace(workspaceA, (c) => insertFile(c, workspaceA));
    await inWorkspace(workspaceB, (c) => insertFile(c, workspaceB));

    const seenByA = await inWorkspace(workspaceA, (c) => c.query('select workspace_id from files'));
    expect(seenByA.rows).toEqual([{ workspace_id: workspaceA }]);
  });

  it('shows nothing without a workspace', async () => {
    const seen = await inWorkspace(null, (c) => c.query('select 1 from files'));
    expect(seen.rowCount).toBe(0);
  });

  it('rejects a row written for another workspace', async () => {
    await expect(inWorkspace(workspaceA, (c) => insertFile(c, workspaceB))).rejects.toThrow(
      /row-level security/,
    );
  });

  it('lets only the system scope read events across workspaces', async () => {
    await inWorkspace(workspaceA, (c) => insertEvent(c, workspaceA));
    await inWorkspace(workspaceB, (c) => insertEvent(c, workspaceB));

    const tenant = await inWorkspace(workspaceA, (c) => c.query('select 1 from outbox_events'));
    const system = await inWorkspace(null, (c) => c.query('select 1 from outbox_events'), 'system');
    expect(tenant.rowCount).toBe(1);
    expect(system.rowCount).toBe(2);
  });

  it('does not open other tables to the system scope', async () => {
    const seen = await inWorkspace(null, (c) => c.query('select 1 from files'), 'system');
    expect(seen.rowCount).toBe(0);
  });
});

describe('immutability (R-GOBD-01)', () => {
  it('forbids changing or deleting a stored file', async () => {
    await expect(
      inWorkspace(workspaceA, (c) => c.query("update files set original_name = 'x.pdf'")),
    ).rejects.toThrow(/permission denied/);
    await expect(inWorkspace(workspaceA, (c) => c.query('delete from files'))).rejects.toThrow(
      /permission denied/,
    );
  });

  it('forbids changing the audit log, even for the table owner', async () => {
    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await owner.query(
        `insert into audit_log
           (id, workspace_id, seq, occurred_at, actor_kind, actor_label, action, entity_type,
            entity_id, summary, event_id, prev_hash, hash)
         values ($1, $2, 1, now(), 'job', 'test', 'probe.created', 'probe', $3, 'Probe', $4, $5, $6)`,
        [uuidv7(), workspaceA, uuidv7(), uuidv7(), '0'.repeat(64), 'b'.repeat(64)],
      );
      await expect(owner.query("update audit_log set summary = 'manipuliert'")).rejects.toThrow(
        /append-only/,
      );
      await expect(owner.query('delete from audit_log')).rejects.toThrow(/append-only/);
      await expect(owner.query('truncate audit_log')).rejects.toThrow(/append-only/);
    } finally {
      await owner.end();
    }
  });

  it('lets an event only be marked as delivered', async () => {
    await inWorkspace(workspaceA, (c) => c.query('update outbox_events set dispatched_at = now()'));
    await expect(
      inWorkspace(workspaceA, (c) => c.query("update outbox_events set summary = 'anders'")),
    ).rejects.toThrow(/only dispatched_at may change/);
  });
});

describe('number sequences (R-NUM-04)', () => {
  it('lets the next number only grow', async () => {
    await inWorkspace(workspaceA, (c) =>
      c.query(
        `insert into number_sequences (workspace_id, type, format, next_value)
         values ($1, 'invoice', 'RE-%NUMBER', 2046)`,
        [workspaceA],
      ),
    );
    // R-NUM-05: while the range has handed out no number, its start value may go down.
    await inWorkspace(workspaceA, (c) => c.query('update number_sequences set next_value = 682'));
    await inWorkspace(workspaceA, (c) =>
      c.query('update number_sequences set next_value = 683, issued_count = issued_count + 1'),
    );
    await expect(
      inWorkspace(workspaceA, (c) => c.query('update number_sequences set next_value = 682')),
    ).rejects.toThrow(/next_value can only grow \(R-NUM-04\)/);
    await inWorkspace(workspaceA, (c) => c.query('update number_sequences set next_value = 2047'));
  });

  it('never lets the count of handed-out numbers go back, nor a first number go below the start', async () => {
    await expect(
      inWorkspace(workspaceA, (c) => c.query('update number_sequences set issued_count = 0')),
    ).rejects.toThrow(/issued_count can only grow/);
    await inWorkspace(workspaceB, (c) =>
      c.query(
        `insert into number_sequences (workspace_id, type, format, next_value)
         values ($1, 'offer', 'AN-%NUMBER', 1001)`,
        [workspaceB],
      ),
    );
    // Lowering and counting in one statement is no start value any more.
    await expect(
      inWorkspace(workspaceB, (c) =>
        c.query('update number_sequences set next_value = 5, issued_count = 1'),
      ),
    ).rejects.toThrow(/R-NUM-04/);
  });

  it('rejects a format without %NUMBER (R-NUM-03)', async () => {
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into number_sequences (workspace_id, type, format, next_value)
           values ($1, 'contact', 'K-%YYYY', 1)`,
          [workspaceA],
        ),
      ),
    ).rejects.toThrow(/number_sequences_format_check/);
  });
});
