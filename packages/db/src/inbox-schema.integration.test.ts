// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for the inbox – a received mail never changes and is never deleted,
// a second read of the same folder position or Message-ID is refused, an attachment only moves
// on in its state, taken and skipped exclude each other (also with NULL), and nothing reaches
// into another workspace.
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

async function inWorkspace<T>(workspaceId: string, fn: (client: pg.Client) => Promise<T>) {
  await app.query('begin');
  try {
    await app.query("select set_config('app.workspace_id', $1, true)", [workspaceId]);
    const result = await fn(app);
    await app.query('commit');
    return result;
  } catch (error) {
    await app.query('rollback');
    throw error;
  }
}

const run = (workspaceId: string, sql: string, values: unknown[] = []) =>
  inWorkspace(workspaceId, (c) => c.query(sql, values));

async function insertAccount(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into mail_accounts (id, workspace_id, from_name, from_email, smtp_host, smtp_port,
       smtp_security, smtp_username, smtp_secret_enc, smtp_key_version, imap_host, imap_port,
       imap_security, imap_username, imap_secret_enc, imap_key_version, sent_folder, is_default)
     values ($1, $2, 'Nordlicht Webstudio', 'hallo@billjack.example', 'smtp.billjack.example', 587,
       'starttls', 'hallo@billjack.example', 'bj1.sealed', 1, 'imap.billjack.example', 993,
       'tls', 'hallo@billjack.example', 'bj1.sealed', 1, 'Sent', false)`,
    [id, workspaceId],
  );
  return id;
}

async function insertMailbox(workspaceId: string, accountId?: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into inbound_mailboxes (id, workspace_id, account_id, enabled, folders)
     values ($1, $2, $3, true, array['INBOX'])`,
    [id, workspaceId, accountId ?? (await insertAccount(workspaceId))],
  );
  return id;
}

let uid = 0;
async function insertMessage(
  workspaceId: string,
  mailboxId: string,
  values: { uid?: number; messageId?: string | null } = {},
): Promise<string> {
  const id = uuidv7();
  uid += 1;
  await run(
    workspaceId,
    `insert into inbound_messages (id, workspace_id, mailbox_id, folder, uid_validity, uid,
       message_id_header, from_address, subject, received_at)
     values ($1, $2, $3, 'INBOX', 7, $4, $5, 'rechnung@lieferant.billjack.example', 'Ihre Rechnung', now())`,
    [
      id,
      workspaceId,
      mailboxId,
      values.uid ?? uid,
      values.messageId === undefined ? `${id}@lieferant.billjack.example` : values.messageId,
    ],
  );
  return id;
}

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 1200, 'application/pdf', $4, 'rechnung.pdf')`,
    [id, workspaceId, 'c'.repeat(64), `test/${id}`],
  );
  return id;
}

let position = 0;
async function insertAttachment(
  workspaceId: string,
  messageId: string,
  values: { state?: string; skipReason?: string | null; fileId?: string | null } = {},
): Promise<string> {
  const id = uuidv7();
  position += 1;
  const skipped = values.state === 'skipped';
  await run(
    workspaceId,
    `insert into inbound_attachments (id, workspace_id, message_id, position, file_name,
       declared_type, size_bytes, state, skip_reason, file_id)
     values ($1, $2, $3, $4, 'rechnung.pdf', 'application/pdf', 1200, $5, $6, $7)`,
    [
      id,
      workspaceId,
      messageId,
      position,
      values.state ?? 'pending',
      values.skipReason === undefined ? (skipped ? 'archive' : null) : values.skipReason,
      values.fileId === undefined
        ? skipped
          ? null
          : await insertFile(workspaceId)
        : values.fileId,
    ],
  );
  return id;
}

const setState = (id: string, state: string, receiptId: string | null = null) =>
  run(workspaceA, 'update inbound_attachments set state = $2, receipt_id = $3 where id = $1', [
    id,
    state,
    receiptId,
  ]);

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

describe('inbound messages', () => {
  it('are never changed or deleted', async () => {
    const id = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    for (const sql of [
      "update inbound_messages set subject = 'Anders' where id = $1",
      'update inbound_messages set uid = uid + 1000 where id = $1',
      'delete from inbound_messages where id = $1',
    ]) {
      await expect(run(workspaceA, sql, [id])).rejects.toMatchObject({ code: IMMUTABLE });
    }
    await expect(run(workspaceA, 'truncate inbound_messages cascade')).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|42501)$/) as unknown,
    });
  });

  it('exist once per folder position and once per Message-ID', async () => {
    const mailbox = await insertMailbox(workspaceA);
    await insertMessage(workspaceA, mailbox, { uid: 9001, messageId: 'eins@billjack.example' });
    await expect(
      insertMessage(workspaceA, mailbox, { uid: 9001, messageId: 'zwei@billjack.example' }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    await expect(
      insertMessage(workspaceA, mailbox, { uid: 9002, messageId: 'eins@billjack.example' }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    // Without a Message-ID only the position counts (NULL never collides).
    await insertMessage(workspaceA, mailbox, { uid: 9003, messageId: null });
    await insertMessage(workspaceA, mailbox, { uid: 9004, messageId: null });
  });

  it('refuse a subject with a line break and an overlong one', async () => {
    const mailbox = await insertMailbox(workspaceA);
    const insert = (subject: string) =>
      run(
        workspaceA,
        `insert into inbound_messages (id, workspace_id, mailbox_id, folder, uid_validity, uid,
           subject, received_at) values ($1, $2, $3, 'INBOX', 7, $4, $5, now())`,
        [uuidv7(), workspaceA, mailbox, 80_000 + subject.length, subject],
      );
    await expect(insert('Rechnung\r\nBcc: x')).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insert('R'.repeat(201))).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await insert('R'.repeat(200));
  });

  it('belong to a mailbox and a mail account of their own workspace', async () => {
    const foreignAccount = await insertAccount(workspaceB);
    await expect(insertMailbox(workspaceA, foreignAccount)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    const foreignMailbox = await insertMailbox(workspaceB);
    await expect(insertMessage(workspaceA, foreignMailbox)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    // Row-level security: workspace B sees nothing of A.
    await insertMessage(workspaceA, await insertMailbox(workspaceA));
    const seen = await run(
      workspaceB,
      'select count(*)::int as n from inbound_messages where workspace_id = $1',
      [workspaceA],
    );
    expect(seen.rows[0]).toEqual({ n: 0 });
  });
});

describe('inbound attachments', () => {
  it('only move on in their state, and never back', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    const id = await insertAttachment(workspaceA, message);
    const receipt = uuidv7();
    await setState(id, 'failed');
    await setState(id, 'pending');
    await setState(id, 'draft', receipt);
    await expect(setState(id, 'pending')).rejects.toMatchObject({ code: IMMUTABLE });
    await setState(id, 'finalized', receipt);
    await expect(setState(id, 'discarded')).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(setState(id, 'draft', uuidv7())).rejects.toMatchObject({ code: IMMUTABLE });

    const skipped = await insertAttachment(workspaceA, message, { state: 'skipped' });
    await expect(setState(skipped, 'draft', receipt)).rejects.toMatchObject({ code: IMMUTABLE });
    await setState(skipped, 'discarded');
  });

  it('keep name, file and reason, and are never deleted', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    const id = await insertAttachment(workspaceA, message);
    for (const sql of [
      "update inbound_attachments set file_name = 'anders.pdf' where id = $1",
      'update inbound_attachments set size_bytes = 1 where id = $1',
      'delete from inbound_attachments where id = $1',
    ]) {
      await expect(run(workspaceA, sql, [id])).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('write the e-invoice result once, when the draft is made', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    const id = await insertAttachment(workspaceA, message);
    await run(
      workspaceA,
      `update inbound_attachments set state = 'draft', receipt_id = $2, e_invoice_syntax = 'cii',
         e_invoice_embedded = false, findings = array['reverse_charge'] where id = $1`,
      [id, uuidv7()],
    );
    await expect(
      run(workspaceA, "update inbound_attachments set findings = '{}' where id = $1", [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('are taken with a file or skipped with a reason – never both, never neither', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    // Taken without a file.
    await expect(
      insertAttachment(workspaceA, message, { fileId: null, skipReason: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // Skipped without a reason (NULL).
    await expect(
      insertAttachment(workspaceA, message, { state: 'skipped', skipReason: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // Skipped with a file.
    await expect(
      insertAttachment(workspaceA, message, {
        state: 'skipped',
        fileId: await insertFile(workspaceA),
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // A reason, but pending.
    await expect(
      insertAttachment(workspaceA, message, { skipReason: 'archive', fileId: null }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    // An unknown reason.
    await expect(
      insertAttachment(workspaceA, message, { state: 'skipped', skipReason: 'virus' }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('have a receipt exactly while draft or finalized', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    const id = await insertAttachment(workspaceA, message);
    await expect(setState(id, 'draft', null)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await setState(id, 'draft', uuidv7());
    await expect(setState(id, 'discarded', uuidv7())).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|23514)$/) as unknown,
    });
    await setState(id, 'discarded', null);
  });

  it('start as pending or skipped, with a file and a mail of their own workspace', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    await expect(
      run(
        workspaceA,
        `insert into inbound_attachments (id, workspace_id, message_id, position, file_name,
           declared_type, size_bytes, state, file_id, receipt_id)
         values ($1, $2, $3, 999, 'a.pdf', 'application/pdf', 1, 'draft', $4, $5)`,
        [uuidv7(), workspaceA, message, await insertFile(workspaceA), uuidv7()],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertAttachment(workspaceA, message, { fileId: await insertFile(workspaceB) }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const foreignMessage = await insertMessage(workspaceB, await insertMailbox(workspaceB));
    await expect(
      run(
        workspaceA,
        `insert into inbound_attachments (id, workspace_id, message_id, position, file_name,
           declared_type, size_bytes, state, skip_reason)
         values ($1, $2, $3, 1, 'a.zip', 'application/zip', 1, 'skipped', 'archive')`,
        [uuidv7(), workspaceA, foreignMessage],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('accept only known findings and e-invoice syntax and embedding together', async () => {
    const message = await insertMessage(workspaceA, await insertMailbox(workspaceA));
    const id = await insertAttachment(workspaceA, message);
    const update = (sql: string) =>
      run(workspaceA, `update inbound_attachments set ${sql} where id = $1`, [id]);
    await expect(update("findings = array['bogus']")).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(update("e_invoice_syntax = 'cii'")).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(update('e_invoice_embedded = true')).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(
      update("e_invoice_syntax = 'pdf', e_invoice_embedded = true"),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('inbound mailboxes and cursors', () => {
  it('check folders, interval and failure (also with NULL)', async () => {
    const account = await insertAccount(workspaceA);
    const insert = (folders: string, interval: number) =>
      run(
        workspaceA,
        `insert into inbound_mailboxes (id, workspace_id, account_id, folders, interval_minutes)
         values ($1, $2, $3, ${folders}, $4)`,
        [uuidv7(), workspaceA, account, interval],
      );
    await expect(insert("'{}'::text[]", 15)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(insert("array['INBOX', null]", 15)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insert("array[E'IN\\nBOX']", 15)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    await expect(insert("array['INBOX']", 7)).rejects.toMatchObject({ code: CHECK_VIOLATION });
    const mailbox = await insertMailbox(workspaceA);
    await expect(
      run(workspaceA, "update inbound_mailboxes set last_failure_detail = 'x' where id = $1", [
        mailbox,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      "update inbound_mailboxes set last_failure_kind = 'auth_failed' where id = $1",
      [mailbox],
    );
  });

  it('keep one cursor per folder, of a mailbox of the same workspace', async () => {
    const mailbox = await insertMailbox(workspaceA);
    const insert = (workspaceId: string, mailboxId: string, validity = 7) =>
      run(
        workspaceId,
        `insert into inbound_folder_cursors (id, workspace_id, mailbox_id, folder, server_key,
           uid_validity, last_uid) values ($1, $2, $3, 'INBOX', $4, $5, 12)`,
        [uuidv7(), workspaceId, mailboxId, 'a'.repeat(64), validity],
      );
    await insert(workspaceA, mailbox);
    await expect(insert(workspaceA, mailbox)).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
    await expect(insert(workspaceB, mailbox)).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(insert(workspaceA, await insertMailbox(workspaceA), 0)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
  });
});
