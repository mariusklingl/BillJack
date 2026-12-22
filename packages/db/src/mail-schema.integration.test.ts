// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the mailbox and the sent messages – a message keeps what was sent, is final once
// sent or failed, is never deleted (R-GOBD-01, R-GOBD-04), carries no line break in a header, and
// one workspace never reaches another one's mailbox, messages or files.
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
const FOREIGN_KEY_VIOLATION = '23503';
const UNIQUE_VIOLATION = '23505';
const HASH = 'c'.repeat(64);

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

const ACCOUNT_COLUMNS = `id, workspace_id, from_name, from_email, smtp_host, smtp_port, smtp_security,
  smtp_username, smtp_secret_enc, smtp_key_version`;

async function insertAccount(workspaceId: string, isDefault = true): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into mail_accounts (${ACCOUNT_COLUMNS}, is_default)
     values ($1, $2, 'Nordlicht Webstudio', 'hallo@billjack.example', 'smtp.billjack.example', 587,
             'starttls', 'hallo@billjack.example', 'bj1.sealed', 1, $3)`,
    [id, workspaceId, isDefault],
  );
  return id;
}

async function insertFile(workspaceId: string, sha256 = HASH): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 2048, 'application/pdf', $4, 'RE-1001.pdf')`,
    [id, workspaceId, sha256, `test/${id}`],
  );
  return id;
}

interface MessageSpec {
  readonly accountId: string;
  readonly fileId: string;
  readonly to?: string[];
  readonly cc?: string[];
  readonly bcc?: string[];
  readonly subject?: string;
  readonly sha256?: string;
  readonly resendOfId?: string | null;
  readonly status?: string;
  readonly attempts?: number;
}

function insertMessage(
  client: pg.Client,
  workspaceId: string,
  spec: MessageSpec,
  id = uuidv7(),
): Promise<pg.QueryResult> {
  return client.query(
    `insert into mail_messages (id, workspace_id, account_id, entity_type, entity_id, resend_of_id,
       status, attempts, from_name, from_email, to_addresses, cc_addresses, bcc_addresses, subject,
       body_text, attachment_file_id, attachment_name, attachment_size_bytes, attachment_sha256,
       message_id_header)
     values ($1, $2, $3, 'invoice', $4, $5, $6, $7, 'Nordlicht Webstudio', 'hallo@billjack.example',
       $8, $9, $10, $11, 'Guten Tag,\nanbei die Rechnung.', $12, 'RE-1001.pdf', 2048, $13, $14)`,
    [
      id,
      workspaceId,
      spec.accountId,
      uuidv7(),
      spec.resendOfId ?? null,
      spec.status ?? 'queued',
      spec.attempts ?? 0,
      spec.to ?? ['buchhaltung@holzwerk.example'],
      spec.cc ?? [],
      spec.bcc ?? [],
      spec.subject ?? 'Rechnung RE-1001',
      spec.fileId,
      spec.sha256 ?? HASH,
      `<${id}@billjack.example>`,
    ],
  );
}

async function queued(workspaceId: string, spec: MessageSpec): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) => insertMessage(c, workspaceId, spec, id));
  return id;
}

const SEND = `update mail_messages set status = 'sent', attempts = 1, sent_at = now(),
  archive_state = 'skipped', retain_until = '2033-12-31' where id = $1`;
const FAIL = `update mail_messages set status = 'failed', attempts = 1, failed_at = now(),
  last_failure_kind = 'auth_failed', last_failure_detail = '535 authentication failed' where id = $1`;

let accountA: string;
let fileA: string;
let fileB: string;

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
  accountA = await insertAccount(workspaceA);
  fileA = await insertFile(workspaceA);
  fileB = await insertFile(workspaceB);
}, 120_000);

afterAll(async () => {
  await app?.end();
  await database?.stop();
});

describe('mail_accounts', () => {
  it('holds one default mailbox per workspace; more are possible besides it', async () => {
    await expect(insertAccount(workspaceA)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    await expect(insertAccount(workspaceA, false)).resolves.toBeTruthy();
  });

  it('takes IMAP complete or not at all – also with NULL in a single field', async () => {
    const id = await insertAccount(workspaceB);
    await expect(
      run(
        workspaceB,
        `update mail_accounts set imap_host = 'imap.billjack.example' where id = $1`,
        [id],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const complete = `update mail_accounts set imap_host = 'imap.billjack.example', imap_port = 993,
      imap_security = 'tls', imap_username = 'hallo', imap_secret_enc = 'bj1.x', imap_key_version = 1,
      sent_folder = $2 where id = $1`;
    await expect(run(workspaceB, complete, [id, null])).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(run(workspaceB, complete, [id, 'Gesendet'])).resolves.toBeTruthy();
  });

  it('refuses an unknown security mode, a port out of range and a line break in the name', async () => {
    await expect(
      run(workspaceA, `update mail_accounts set smtp_security = 'ssl' where id = $1`, [accountA]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(workspaceA, `update mail_accounts set smtp_port = 70000 where id = $1`, [accountA]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      run(
        workspaceA,
        `update mail_accounts set from_name = E'Jana\\r\\nBcc: x@y.example' where id = $1`,
        [accountA],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('never moves to another workspace', async () => {
    await expect(
      run(workspaceA, `update mail_accounts set workspace_id = $2 where id = $1`, [
        accountA,
        workspaceB,
      ]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('is invisible to another workspace', async () => {
    const rows = await run(workspaceB, 'select id from mail_accounts where id = $1', [accountA]);
    expect(rows.rowCount).toBe(0);
  });
});

describe('mail_messages', () => {
  it('starts queued and untried', async () => {
    await expect(
      inWorkspace(workspaceA, (c) =>
        insertMessage(c, workspaceA, { accountId: accountA, fileId: fileA, status: 'sent' }),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        insertMessage(c, workspaceA, { accountId: accountA, fileId: fileA, attempts: 2 }),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('keeps what is sent while queued; only the delivery state moves on', async () => {
    const id = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    for (const change of [
      `subject = 'Andere Rechnung'`,
      `to_addresses = array['jemand@billjack.example']`,
      `body_text = 'neu'`,
      `attachment_sha256 = '${'d'.repeat(64)}'`,
      `message_id_header = '<x@billjack.example>'`,
    ]) {
      await expect(
        run(workspaceA, `update mail_messages set ${change} where id = $1`, [id]),
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
    await run(
      workspaceA,
      `update mail_messages set attempts = 1, next_attempt_at = now(),
         last_failure_kind = 'timeout' where id = $1`,
      [id],
    );
    await expect(
      run(workspaceA, `update mail_messages set attempts = 0 where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-GOBD-01: a sent message cannot change any more', async () => {
    const id = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    await run(workspaceA, SEND, [id]);
    await expect(
      run(workspaceA, `update mail_messages set archive_state = 'stored' where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      run(workspaceA, `update mail_messages set updated_at = now() where id = $1`, [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-GOBD-01: a failed message cannot change any more', async () => {
    const id = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    await run(workspaceA, FAIL, [id]);
    await expect(
      run(
        workspaceA,
        `update mail_messages set status = 'queued', failed_at = null where id = $1`,
        [id],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-GOBD-04: no message is ever deleted or truncated', async () => {
    const id = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    await expect(
      run(workspaceA, 'delete from mail_messages where id = $1', [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(run(workspaceA, 'truncate mail_messages')).rejects.toBeTruthy();
  });

  it('keeps a mailbox that has messages', async () => {
    await queued(workspaceA, { accountId: accountA, fileId: fileA });
    await expect(
      run(workspaceA, 'delete from mail_accounts where id = $1', [accountA]),
    ).rejects.toMatchObject({ code: FOREIGN_KEY_VIOLATION });
  });

  it('every state has exactly what belongs to it – also with NULL', async () => {
    const id = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    // sent without archive state / retention / with a next attempt
    for (const change of [
      `status = 'sent', attempts = 1, sent_at = now(), retain_until = '2033-12-31'`,
      `status = 'sent', attempts = 1, sent_at = now(), archive_state = 'stored'`,
      `status = 'sent', attempts = 1, sent_at = now(), archive_state = 'stored',
         retain_until = '2033-12-31', next_attempt_at = now()`,
      `status = 'sent', attempts = 0, sent_at = now(), archive_state = 'stored',
         retain_until = '2033-12-31'`,
      // failed without a reason, queued with a sent instant, a detail without a kind
      `status = 'failed', failed_at = now()`,
      `sent_at = now()`,
      `last_failure_detail = 'irgendwas'`,
      `attempts = 7`,
    ]) {
      await expect(
        run(workspaceA, `update mail_messages set ${change} where id = $1`, [id]),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('refuses headers with a line break and more than ten recipients', async () => {
    const ten = Array.from({ length: 10 }, (_, index) => `kunde${String(index)}@billjack.example`);
    for (const spec of [
      { subject: 'Rechnung\r\nBcc: fremd@billjack.example' },
      { to: ['buchhaltung@holzwerk.example\r\nBcc: fremd@billjack.example'] },
      { to: [] },
      { to: ten, cc: ['noch.einer@billjack.example'] },
    ]) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          insertMessage(c, workspaceA, { accountId: accountA, fileId: fileA, ...spec }),
        ),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
    await expect(
      queued(workspaceA, { accountId: accountA, fileId: fileA, to: ten }),
    ).resolves.toBeTruthy();
  });

  it('attaches only a file of its own workspace, with the stored hash', async () => {
    await expect(queued(workspaceA, { accountId: accountA, fileId: fileB })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(
      queued(workspaceA, { accountId: accountA, fileId: fileA, sha256: 'e'.repeat(64) }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('uses only a mailbox and a repeated message of its own workspace', async () => {
    const accountB = (
      await run(workspaceB, 'select id from mail_accounts where workspace_id = $1 limit 1', [
        workspaceB,
      ])
    ).rows[0] as { id: string };
    await expect(
      queued(workspaceA, { accountId: accountB.id, fileId: fileA }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const original = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    await run(workspaceA, SEND, [original]);
    const again = await queued(workspaceA, {
      accountId: accountA,
      fileId: fileA,
      resendOfId: original,
    });
    expect(again).toBeTruthy();
    const fileOfB = await insertFile(workspaceB);
    await expect(
      queued(workspaceB, { accountId: accountB.id, fileId: fileOfB, resendOfId: original }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('is invisible to another workspace', async () => {
    const id = await queued(workspaceA, { accountId: accountA, fileId: fileA });
    const rows = await run(workspaceB, 'select id from mail_messages where id = $1', [id]);
    expect(rows.rowCount).toBe(0);
  });
});
