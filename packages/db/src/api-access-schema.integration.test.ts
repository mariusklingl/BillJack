// Integration test against a real PostgreSQL (Testcontainers): what the database itself guarantees
// for API tokens, webhooks and their deliveries – a token never changes except "last used" and a
// final revocation, only members get tokens, nothing is ever deleted, a finished delivery stays as
// it is, and one workspace never sees another one's rows (the kernel's system scope may read
// tokens, which is how a token is found before its workspace is known).
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from './id.ts';
import { startTestDatabase, type TestDatabase } from './testing/index.ts';

let database: TestDatabase;
let app: pg.Client;

const workspaceA = uuidv7();
const workspaceB = uuidv7();
const member = uuidv7();
const stranger = uuidv7();
const IMMUTABLE = 'BJ001';
const CHECK_VIOLATION = '23514';
const UNIQUE_VIOLATION = '23505';

async function inScope<T>(
  setting: { workspaceId?: string; system?: boolean },
  run: (client: pg.Client) => Promise<T>,
): Promise<T> {
  await app.query('begin');
  try {
    if (setting.workspaceId) {
      await app.query("select set_config('app.workspace_id', $1, true)", [setting.workspaceId]);
    }
    if (setting.system) await app.query("select set_config('app.scope', 'system', true)");
    const result = await run(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inScope({ workspaceId }, (c) => c.query(sql, values));

const hashOf = (n: number) => n.toString(16).padStart(64, '0');
let hashCounter = 1;

interface TokenSpec {
  readonly workspaceId?: string;
  readonly userId?: string;
  readonly hash?: string;
  readonly prefix?: string;
  readonly scopes?: string[];
  readonly revokedAt?: string | null;
  readonly revokedBy?: string | null;
  readonly name?: string;
}

async function insertToken(spec: TokenSpec = {}): Promise<string> {
  const id = uuidv7();
  const workspaceId = spec.workspaceId ?? workspaceA;
  await run(
    workspaceId,
    `insert into api_tokens (id, workspace_id, user_id, name, token_prefix, token_hash, scopes,
       expires_at, revoked_at, revoked_by)
     values ($1, $2, $3, $4, $5, $6, $7, now() + interval '90 days', $8, $9)`,
    [
      id,
      workspaceId,
      spec.userId ?? member,
      spec.name ?? 'Buchhaltungs-Skript',
      spec.prefix ?? 'bj_AbCdEfGh',
      spec.hash ?? hashOf((hashCounter += 1)),
      spec.scopes ?? ['read'],
      spec.revokedAt ?? null,
      spec.revokedBy ?? null,
    ],
  );
  return id;
}

async function insertWebhook(workspaceId = workspaceA): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into webhooks (id, workspace_id, url, events, secret_enc, secret_key_version, created_by)
     values ($1, $2, 'https://hooks.billjack.example/eingang', array['invoice.finalized'],
             'bj1.sealed', 1, $3)`,
    [id, workspaceId, member],
  );
  return id;
}

async function insertDelivery(
  webhookId: string,
  options: { workspaceId?: string; eventId?: string | null; status?: string } = {},
): Promise<string> {
  const id = uuidv7();
  const workspaceId = options.workspaceId ?? workspaceA;
  await run(
    workspaceId,
    `insert into webhook_deliveries (id, workspace_id, webhook_id, event_id, event_type, body, status)
     values ($1, $2, $3, $4, 'invoice.finalized', '{"id":"x"}'::jsonb, $5)`,
    [
      id,
      workspaceId,
      webhookId,
      options.eventId === undefined ? uuidv7() : options.eventId,
      options.status ?? 'pending',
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
    [member, stranger],
  );
  await app.query(
    `insert into workspace_members (workspace_id, user_id, role)
     values ($1, $2, 'owner'), ($3, $4, 'owner')`,
    [workspaceA, member, workspaceB, stranger],
  );
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('api_tokens', () => {
  it('stores a token of a member', async () => {
    const id = await insertToken({ scopes: ['read', 'draft', 'finalize', 'send', 'bank'] });
    const { rows } = await run(workspaceA, 'select scopes from api_tokens where id = $1', [id]);
    expect(rows[0]).toEqual({ scopes: ['read', 'draft', 'finalize', 'send', 'bank'] });
  });

  it('refuses a token for a user who is not a member of the workspace', async () => {
    await expect(insertToken({ userId: stranger })).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('refuses unknown scopes, no scopes, a malformed hash or prefix, a name with a line break', async () => {
    await expect(insertToken({ scopes: ['read', 'manage'] })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertToken({ scopes: [] })).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insertToken({ hash: 'bj_klartext' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertToken({ prefix: 'bj_zu-lang-fuer-den-praefix' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insertToken({ name: 'Zeile\nzwei' })).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });

  it('keeps each hash unique', async () => {
    const hash = hashOf(9_999);
    await insertToken({ hash });
    await expect(insertToken({ hash })).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('starts unused and active – revoked at and by come both or not at all (also with NULL)', async () => {
    await expect(
      insertToken({ revokedAt: '2027-01-01T00:00:00Z', revokedBy: member }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const id = await insertToken();
    await expect(
      run(workspaceA, 'update api_tokens set revoked_at = now() where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, 'update api_tokens set revoked_by = $2 where id = $1', [id, member]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('lets only "last used" and the revocation change', async () => {
    const id = await insertToken();
    await run(workspaceA, 'update api_tokens set last_used_at = now() where id = $1', [id]);
    for (const change of [
      "scopes = array['read', 'finalize']",
      `token_hash = '${hashOf(4_242)}'`,
      "name = 'Anderer Name'",
      "expires_at = now() + interval '300 days'",
      `user_id = '${stranger}'`,
    ]) {
      await expect(
        run(workspaceA, `update api_tokens set ${change} where id = $1`, [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('makes a revocation final', async () => {
    const id = await insertToken();
    await run(
      workspaceA,
      'update api_tokens set revoked_at = now(), revoked_by = $2 where id = $1',
      [id, member],
    );
    await expect(
      run(workspaceA, 'update api_tokens set revoked_at = null, revoked_by = null where id = $1', [
        id,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, "update api_tokens set revoked_at = now() - interval '1 day' where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('never deletes a token', async () => {
    const id = await insertToken();
    await expect(
      run(workspaceA, 'delete from api_tokens where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(run(workspaceA, 'truncate api_tokens')).rejects.toBeDefined();
  });

  it('shows tokens only to their workspace – and to the system scope of the kernel', async () => {
    const id = await insertToken();
    const fromB = await run(workspaceB, 'select id from api_tokens where id = $1', [id]);
    expect(fromB.rows).toEqual([]);
    const withoutScope = await inScope({}, (c) =>
      c.query('select id from api_tokens where id = $1', [id]),
    );
    expect(withoutScope.rows).toEqual([]);
    const system = await inScope({ system: true }, (c) =>
      c.query('select id from api_tokens where id = $1', [id]),
    );
    expect(system.rows).toEqual([{ id }]);
  });
});

describe('webhooks', () => {
  it('pauses with reason and time, or runs without both (also with NULL)', async () => {
    const id = await insertWebhook();
    await expect(
      run(workspaceA, "update webhooks set status = 'paused' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, "update webhooks set status = 'paused', paused_at = now() where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, "update webhooks set paused_reason = 'manual' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      "update webhooks set status = 'paused', paused_at = now(), paused_reason = 'failures' where id = $1",
      [id],
    );
    await expect(
      run(workspaceA, "update webhooks set paused_reason = 'vergessen' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('refuses a target that is not http(s) and an empty event list', async () => {
    const id = await insertWebhook();
    await expect(
      run(workspaceA, "update webhooks set url = 'file:///etc/passwd' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, "update webhooks set events = '{}' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('keeps id, workspace and creator, never deletes, and freezes a deleted webhook', async () => {
    const id = await insertWebhook();
    await expect(
      run(workspaceA, 'update webhooks set created_by = $2 where id = $1', [id, stranger]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(run(workspaceA, 'delete from webhooks where id = $1', [id])).rejects.toMatchObject(
      {
        code: IMMUTABLE,
      },
    );
    await run(workspaceA, 'update webhooks set deleted_at = now() where id = $1', [id]);
    await expect(
      run(workspaceA, 'update webhooks set deleted_at = null where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('is invisible to another workspace', async () => {
    const id = await insertWebhook();
    const fromB = await run(workspaceB, 'select id from webhooks where id = $1', [id]);
    expect(fromB.rows).toEqual([]);
  });
});

describe('webhook_deliveries', () => {
  it('starts pending and untried, for a webhook of the same workspace', async () => {
    const webhook = await insertWebhook();
    await expect(insertDelivery(webhook, { status: 'succeeded' })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(insertDelivery(webhook, { workspaceId: workspaceB })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await insertDelivery(webhook);
  });

  it('delivers an event to a webhook once; test deliveries (no event) may repeat', async () => {
    const webhook = await insertWebhook();
    const eventId = uuidv7();
    await insertDelivery(webhook, { eventId });
    await expect(insertDelivery(webhook, { eventId })).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await insertDelivery(webhook, { eventId: null });
    await insertDelivery(webhook, { eventId: null });
  });

  it('needs delivered_at for success and a failure kind for failure (also with NULL)', async () => {
    const webhook = await insertWebhook();
    const id = await insertDelivery(webhook);
    await expect(
      run(workspaceA, "update webhook_deliveries set status = 'succeeded' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, "update webhook_deliveries set status = 'failed' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, 'update webhook_deliveries set delivered_at = now() where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        "update webhook_deliveries set status = 'succeeded', delivered_at = now(), failure_kind = 'timeout' where id = $1",
        [id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, "update webhook_deliveries set failure_kind = 'unbekannt' where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('keeps what is sent, counts attempts up, and freezes a finished delivery', async () => {
    const webhook = await insertWebhook();
    const id = await insertDelivery(webhook);
    await expect(
      run(workspaceA, `update webhook_deliveries set body = '{"id":"y"}'::jsonb where id = $1`, [
        id,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await run(
      workspaceA,
      "update webhook_deliveries set attempts = 2, failure_kind = 'timeout' where id = $1",
      [id],
    );
    await expect(
      run(workspaceA, 'update webhook_deliveries set attempts = 1 where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await run(
      workspaceA,
      `update webhook_deliveries set status = 'succeeded', attempts = 3, failure_kind = null,
         response_status = 204, delivered_at = now() where id = $1`,
      [id],
    );
    await expect(
      run(workspaceA, 'update webhook_deliveries set response_status = 500 where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, 'delete from webhook_deliveries where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('allows at most six attempts', async () => {
    const webhook = await insertWebhook();
    const id = await insertDelivery(webhook);
    await expect(
      run(workspaceA, 'update webhook_deliveries set attempts = 7 where id = $1', [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});
