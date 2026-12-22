// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the search index and the activities – the extension for similar spellings is
// there and usable by the app role, the index is one row per record and workspace, one workspace
// never sees the rows of another, an activity is never changed or deleted, once per event and
// record, and its contact belongs to the same workspace.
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

async function run(workspaceId: string, sql: string, values: unknown[] = []) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await app.query(sql, values);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

async function insertContact(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into contacts (id, workspace_id, kind, organization_name, display_name)
     values ($1, $2, 'organization', 'Tischlerei Holzwerk GmbH', 'Tischlerei Holzwerk GmbH')`,
    [id, workspaceId],
  );
  return id;
}

function insertDocument(
  workspaceId: string,
  spec: { entityType?: string; entityId?: string; title?: string; text?: string } = {},
) {
  return run(
    workspaceId,
    `insert into search_documents (id, workspace_id, entity_type, entity_id, title, search_text)
     values ($1, $2, $3, $4, $5, $6)`,
    [
      uuidv7(),
      workspaceId,
      spec.entityType ?? 'contact',
      spec.entityId ?? uuidv7(),
      spec.title ?? 'Sonnenhof GmbH',
      spec.text ?? 'sonnenhof gmbh',
    ],
  );
}

function insertActivity(
  workspaceId: string,
  spec: {
    id?: string;
    contactId?: string | null;
    entityType?: string;
    entityId?: string;
    kind?: string;
    actorKind?: string;
    actorLabel?: string | null;
    sourceEventId?: string;
    ref?: string;
  } = {},
) {
  return run(
    workspaceId,
    `insert into activities (id, workspace_id, entity_type, entity_id, contact_id, kind, occurred_at,
                             actor_kind, actor_label, source_event_id, ref)
     values ($1, $2, $3, $4, $5, $6, now(), $7, $8, $9, $10::jsonb)`,
    [
      spec.id ?? uuidv7(),
      workspaceId,
      spec.entityType ?? 'invoice',
      spec.entityId ?? uuidv7(),
      spec.contactId ?? null,
      spec.kind ?? 'document_finalized',
      spec.actorKind ?? 'user',
      spec.actorLabel ?? null,
      spec.sourceEventId ?? uuidv7(),
      spec.ref ?? '{}',
    ],
  );
}

async function sqlState(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
    return undefined;
  } catch (error) {
    return error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
  }
}

let contactA: string;
let contactB: string;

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
  contactA = await insertContact(workspaceA);
  contactB = await insertContact(workspaceB);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('search_documents', () => {
  it('the app role can use the trigram functions of the extension', async () => {
    const result = await run(
      workspaceA,
      "select word_similarity('sonenhof', 'sonnenhof gmbh') > 0.4 as similar, 'sonenhof' <% 'sonnenhof gmbh' as matches",
    );
    expect(result.rows[0]).toEqual({ similar: true, matches: true });
  });

  it('keeps one row per record and workspace', async () => {
    const entityId = uuidv7();
    await insertDocument(workspaceA, { entityId });
    expect(await sqlState(insertDocument(workspaceA, { entityId }))).toBe(UNIQUE_VIOLATION);
    // The same record id in another workspace is another row.
    await insertDocument(workspaceB, { entityId });
  });

  it('rejects a kind it does not know and an empty title', async () => {
    expect(await sqlState(insertDocument(workspaceA, { entityType: 'note' }))).toBe(
      CHECK_VIOLATION,
    );
    expect(await sqlState(insertDocument(workspaceA, { title: '' }))).toBe(CHECK_VIOLATION);
  });

  it('builds the full-text vector itself', async () => {
    const entityId = uuidv7();
    await insertDocument(workspaceA, { entityId, text: 'rechnung re-2026-0677 sonnenhof' });
    const result = await run(
      workspaceA,
      `select count(*)::int as hits from search_documents
        where entity_id = $1 and search_vector @@ websearch_to_tsquery('german', 'sonnenhof')`,
      [entityId],
    );
    expect(result.rows[0]).toEqual({ hits: 1 });
  });

  it('shows a workspace only its own rows – also to the similarity search', async () => {
    const secret = 'Zeitgeist Verlag';
    await insertDocument(workspaceB, { title: secret, text: 'zeitgeist verlag' });
    const result = await run(
      workspaceA,
      "select title from search_documents where 'zeitgeist' <% search_text or search_text ilike '%zeitgeist%'",
    );
    expect(result.rows).toEqual([]);
    const own = await run(
      workspaceB,
      "select title from search_documents where 'zeitgeist' <% search_text",
    );
    expect(own.rows).toEqual([{ title: secret }]);
  });

  it('refuses a row written into another workspace', async () => {
    await expect(
      run(
        workspaceA,
        `insert into search_documents (id, workspace_id, entity_type, entity_id, title, search_text)
         values ($1, $2, 'contact', $3, 'x', 'x')`,
        [uuidv7(), workspaceB, uuidv7()],
      ),
    ).rejects.toThrow();
  });
});

describe('activities', () => {
  it('stores an activity with its contact and reads it back', async () => {
    const entityId = uuidv7();
    await insertActivity(workspaceA, {
      entityId,
      contactId: contactA,
      ref: '{"number":"RE-1","amountCents":11997}',
    });
    const result = await run(
      workspaceA,
      'select kind, contact_id, ref from activities where entity_id = $1',
      [entityId],
    );
    expect(result.rows).toEqual([
      {
        kind: 'document_finalized',
        contact_id: contactA,
        ref: { number: 'RE-1', amountCents: 11997 },
      },
    ]);
  });

  it('is never changed', async () => {
    const id = uuidv7();
    await insertActivity(workspaceA, { id });
    expect(
      await sqlState(
        run(workspaceA, "update activities set kind = 'document_paid' where id = $1", [id]),
      ),
    ).toBe(IMMUTABLE);
  });

  it('is never deleted or truncated', async () => {
    const id = uuidv7();
    await insertActivity(workspaceA, { id });
    expect(await sqlState(run(workspaceA, 'delete from activities where id = $1', [id]))).toBe(
      IMMUTABLE,
    );
    expect(await sqlState(run(workspaceA, 'truncate activities'))).toBeDefined();
  });

  it('is written once per event and record', async () => {
    const sourceEventId = uuidv7();
    const entityId = uuidv7();
    await insertActivity(workspaceA, { sourceEventId, entityId });
    expect(await sqlState(insertActivity(workspaceA, { sourceEventId, entityId }))).toBe(
      UNIQUE_VIOLATION,
    );
    // The same event may show on another record (a document and its contact).
    await insertActivity(workspaceA, { sourceEventId, entityId: uuidv7() });
  });

  it('refuses a contact of another workspace', async () => {
    expect(await sqlState(insertActivity(workspaceA, { contactId: contactB }))).toBe(IMMUTABLE);
    expect(await sqlState(insertActivity(workspaceA, { contactId: uuidv7() }))).toBe(IMMUTABLE);
  });

  it('knows only its kinds and actors, and a label only for jobs', async () => {
    expect(await sqlState(insertActivity(workspaceA, { kind: 'invoice_sent_by_pigeon' }))).toBe(
      CHECK_VIOLATION,
    );
    expect(await sqlState(insertActivity(workspaceA, { actorKind: 'robot' }))).toBe(
      CHECK_VIOLATION,
    );
    expect(await sqlState(insertActivity(workspaceA, { actorKind: 'user', actorLabel: 'x' }))).toBe(
      CHECK_VIOLATION,
    );
    await insertActivity(workspaceA, { actorKind: 'job', actorLabel: 'recurring.run' });
  });

  it('keeps the reference an object', async () => {
    expect(await sqlState(insertActivity(workspaceA, { ref: '[1]' }))).toBe(CHECK_VIOLATION);
  });

  it('shows a workspace only its own activities', async () => {
    const entityId = uuidv7();
    await insertActivity(workspaceB, { entityId });
    const result = await run(workspaceA, 'select id from activities where entity_id = $1', [
      entityId,
    ]);
    expect(result.rows).toEqual([]);
  });
});
