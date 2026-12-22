// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for offers – a draft is free; a finalized offer and its items are
// locked, its status only moves forward, sending and deciding are marked once, an invoice is linked
// once and only while accepted (and drops with a discarded draft); a new version replaces only an
// open or rejected offer; one workspace never reaches another one's offers.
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

async function insertDraft(
  workspaceId: string,
  previous: { id: string; version: number } | null = null,
): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into offers (id, workspace_id, subject, previous_offer_id, version)
     values ($1, $2, 'Relaunch der Website', $3, $4)`,
    [id, workspaceId, previous?.id ?? null, previous ? previous.version + 1 : 1],
  );
  return id;
}

const insertItem = (client: pg.Client, workspaceId: string, offerId: string, position: number) =>
  client.query(
    `insert into offer_items
       (id, workspace_id, offer_id, position, name, quantity, unit_price_cents, net_cents, gross_cents)
     values ($1, $2, $3, $4, 'Konzept und Gestaltung', 12, 9000, 108000, 108000)`,
    [uuidv7(), workspaceId, offerId, position],
  );

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await run(
    workspaceId,
    `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
     values ($1, $2, $3, 1200, 'application/pdf', $4, 'angebot.pdf')`,
    [id, workspaceId, 'b'.repeat(64), `test/${id}`],
  );
  return id;
}

const FINALIZE = `update offers set
    status = 'open', number = $2, finalized_at = now(), offer_date = '2027-03-05',
    valid_until = '2027-04-04', recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
    issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
    header_text_resolved = 'Guten Tag,', footer_text_resolved = '',
    net_cents = 108000, gross_cents = 108000, pdf_file_id = $3, pdf_sha256 = $4
  where id = $1`;

let numberCounter = 1000;
const nextNumber = () => {
  numberCounter += 1;
  return `AN-${String(numberCounter)}`;
};

/** A draft with one item, finalized the way the service does it. */
async function insertFinalized(
  workspaceId: string,
  previous: { id: string; version: number } | null = null,
): Promise<string> {
  const id = await insertDraft(workspaceId, previous);
  const fileId = await insertFile(workspaceId);
  await inWorkspace(workspaceId, async (c) => {
    await insertItem(c, workspaceId, id, 1);
    await c.query(FINALIZE, [id, nextNumber(), fileId, 'b'.repeat(64)]);
  });
  return id;
}

async function insertInvoiceDraft(workspaceId: string, kind = 'invoice'): Promise<string> {
  const id = uuidv7();
  const origin = kind === 'correction' ? await insertFinalizedInvoice(workspaceId) : null;
  await run(
    workspaceId,
    `insert into invoices (id, workspace_id, kind, corrects_invoice_id, correction_kind)
     values ($1, $2, $3, $4, $5)`,
    [id, workspaceId, kind, origin, origin ? 'cancellation' : null],
  );
  return id;
}

async function insertFinalizedInvoice(workspaceId: string): Promise<string> {
  const id = uuidv7();
  const fileId = await insertFile(workspaceId);
  await run(workspaceId, 'insert into invoices (id, workspace_id) values ($1, $2)', [
    id,
    workspaceId,
  ]);
  await run(
    workspaceId,
    `update invoices set status = 'open', number = $2, finalized_at = now(),
       invoice_date = '2027-03-05', service_date = '2027-03-05',
       recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
       issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
       header_text_resolved = '', footer_text_resolved = '', pdf_file_id = $3,
       pdf_sha256 = $4, retain_until = '2035-12-31'
     where id = $1`,
    [id, `RE-${uuidv7().slice(-6)}`, fileId, 'b'.repeat(64)],
  );
  return id;
}

const statusOf = async (workspaceId: string, id: string) =>
  (await run(workspaceId, 'select status, invoice_id from offers where id = $1', [id])).rows[0] as {
    status: string;
    invoice_id: string | null;
  };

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

describe('a draft', () => {
  it('can be changed and deleted, with its items', async () => {
    const id = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, async (c) => {
      await insertItem(c, workspaceA, id, 1);
      await c.query("update offer_items set name = 'Wartung' where offer_id = $1", [id]);
      await c.query("update offers set subject = 'Neu', revision = revision + 1 where id = $1", [
        id,
      ]);
      await c.query('delete from offer_items where offer_id = $1', [id]);
      await c.query('delete from offers where id = $1', [id]);
    });
    expect((await run(workspaceA, 'select 1 from offers where id = $1', [id])).rowCount).toBe(0);
  });

  it('starts as a draft: no finalized insert', async () => {
    await expect(
      run(
        workspaceA,
        `insert into offers (id, workspace_id, status, finalized_at) values ($1, $2, 'open', now())`,
        [uuidv7(), workspaceA],
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('has no number, no PDF, no decision and no invoice', async () => {
    const id = await insertDraft(workspaceA);
    for (const change of [
      "number = 'AN-9999'",
      'decided_at = now()',
      "pdf_sha256 = 'x'",
      'sent_at = now()',
    ]) {
      await expect(
        run(workspaceA, `update offers set ${change} where id = $1`, [id]),
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('cannot be finalized without number, snapshots, dates and PDF', async () => {
    const id = await insertDraft(workspaceA);
    await expect(
      run(workspaceA, "update offers set status = 'open', finalized_at = now() where id = $1", [
        id,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('a draft may hold any dates; a finalized offer is valid on or after its offer date', async () => {
    const id = await insertDraft(workspaceA);
    // The check of the offers module names the problem; the draft can still be saved.
    await run(
      workspaceA,
      "update offers set offer_date = '2027-03-05', valid_until = '2027-03-04' where id = $1",
      [id],
    );
    const fileId = await insertFile(workspaceA);
    await expect(
      run(
        workspaceA,
        FINALIZE.replace("valid_until = '2027-04-04'", "valid_until = '2027-03-04'"),
        [id, nextNumber(), fileId, 'b'.repeat(64)],
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('names a version and its previous offer together', async () => {
    await expect(
      run(workspaceA, 'insert into offers (id, workspace_id, version) values ($1, $2, 2)', [
        uuidv7(),
        workspaceA,
      ]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('a finalized offer', () => {
  it('cannot change its content, items or be deleted', async () => {
    const id = await insertFinalized(workspaceA);
    for (const sql of [
      "update offers set subject = 'Anders' where id = $1",
      'update offers set gross_cents = 1, net_cents = 1 where id = $1',
      "update offers set valid_until = '2027-12-31' where id = $1",
      "update offer_items set name = 'Anders' where offer_id = $1",
      'delete from offer_items where offer_id = $1',
      'delete from offers where id = $1',
    ]) {
      await expect(run(workspaceA, sql, [id])).rejects.toMatchObject({ code: IMMUTABLE });
    }
    await expect(
      inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 2)),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('moves open → accepted, never back; the decision is set once', async () => {
    const id = await insertFinalized(workspaceA);
    await expect(
      run(workspaceA, "update offers set status = 'accepted' where id = $1", [id]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      "update offers set status = 'accepted', decided_at = now() where id = $1",
      [id],
    );
    for (const sql of [
      "update offers set status = 'open', decided_at = null where id = $1",
      "update offers set status = 'rejected' where id = $1",
      "update offers set decided_at = now() + interval '1 day' where id = $1",
    ]) {
      await expect(run(workspaceA, sql, [id])).rejects.toMatchObject({
        code: expect.stringMatching(/^(BJ001|23514)$/) as unknown,
      });
    }
  });

  it('marks the first sending once', async () => {
    const id = await insertFinalized(workspaceA);
    await run(workspaceA, 'update offers set sent_at = now() where id = $1', [id]);
    await expect(
      run(workspaceA, "update offers set sent_at = now() + interval '1 hour' where id = $1", [id]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('links an invoice only while accepted, once, and only one of this workspace', async () => {
    const id = await insertFinalized(workspaceA);
    const invoice = await insertInvoiceDraft(workspaceA);
    await expect(
      run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, invoice]),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await run(
      workspaceA,
      "update offers set status = 'accepted', decided_at = now() where id = $1",
      [id],
    );
    const foreign = await insertInvoiceDraft(workspaceB);
    await expect(
      run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, foreign]),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|23503)$/) as unknown });
    const correction = await insertInvoiceDraft(workspaceA, 'correction');
    await expect(
      run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, correction]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, invoice]);
    const other = await insertInvoiceDraft(workspaceA);
    await expect(
      run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, other]),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    // A second offer cannot take the same invoice.
    const second = await insertFinalized(workspaceA);
    await run(
      workspaceA,
      "update offers set status = 'accepted', decided_at = now() where id = $1",
      [second],
    );
    await expect(
      run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [second, invoice]),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });

  it('drops the link when the invoice draft is discarded, and can link a new one', async () => {
    const id = await insertFinalized(workspaceA);
    await run(
      workspaceA,
      "update offers set status = 'accepted', decided_at = now() where id = $1",
      [id],
    );
    const invoice = await insertInvoiceDraft(workspaceA);
    await run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, invoice]);
    await run(workspaceA, 'delete from invoices where id = $1', [invoice]);
    expect((await statusOf(workspaceA, id)).invoice_id).toBeNull();
    const again = await insertInvoiceDraft(workspaceA);
    await run(workspaceA, 'update offers set invoice_id = $2 where id = $1', [id, again]);
    expect((await statusOf(workspaceA, id)).invoice_id).toBe(again);
  });
});

describe('versions', () => {
  it('a new version replaces an open or rejected offer, never an accepted one', async () => {
    const open = await insertFinalized(workspaceA);
    const next = await insertFinalized(workspaceA, { id: open, version: 1 });
    await run(workspaceA, "update offers set status = 'superseded' where id = $1", [open]);
    expect((await statusOf(workspaceA, open)).status).toBe('superseded');
    // A superseded offer gets no further version and stays superseded.
    await expect(insertDraft(workspaceA, { id: open, version: 1 })).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|23505)$/) as unknown,
    });
    await expect(
      run(workspaceA, "update offers set status = 'open' where id = $1", [open]),
    ).rejects.toMatchObject({ code: IMMUTABLE });

    const accepted = await insertFinalized(workspaceA);
    await run(
      workspaceA,
      "update offers set status = 'accepted', decided_at = now() where id = $1",
      [accepted],
    );
    await expect(insertDraft(workspaceA, { id: accepted, version: 1 })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    expect((await statusOf(workspaceA, next)).status).toBe('open');
  });

  it('counts the version on from the previous offer', async () => {
    const first = await insertFinalized(workspaceA);
    await expect(insertDraft(workspaceA, { id: first, version: 3 })).rejects.toMatchObject({
      code: IMMUTABLE,
    });
  });
});

describe('workspaces', () => {
  it('see only their own offers and never link a foreign contact or offer', async () => {
    const id = await insertFinalized(workspaceA);
    const seen = await run(workspaceB, 'select 1 from offers where id = $1', [id]);
    expect(seen.rowCount).toBe(0);
    await expect(insertDraft(workspaceB, { id, version: 1 })).rejects.toMatchObject({
      code: expect.stringMatching(/^(BJ001|23503)$/) as unknown,
    });
    const contact = uuidv7();
    await run(
      workspaceA,
      `insert into contacts (id, workspace_id, kind, organization_name, display_name)
       values ($1, $2, 'organization', 'Tischlerei Holzwerk GmbH', 'Tischlerei Holzwerk GmbH')`,
      [contact, workspaceA],
    );
    await expect(
      run(workspaceB, 'insert into offers (id, workspace_id, contact_id) values ($1, $2, $3)', [
        uuidv7(),
        workspaceB,
        contact,
      ]),
    ).rejects.toMatchObject({ code: expect.stringMatching(/^(BJ001|23503)$/) as unknown });
  });

  it('numbers are unique per workspace', async () => {
    const a = await insertFinalized(workspaceA);
    const number = (await run(workspaceA, 'select number from offers where id = $1', [a]))
      .rows[0] as { number: string };
    const draft = await insertDraft(workspaceA);
    const fileId = await insertFile(workspaceA);
    await expect(
      inWorkspace(workspaceA, async (c) => {
        await insertItem(c, workspaceA, draft, 1);
        await c.query(FINALIZE, [draft, number.number, fileId, 'b'.repeat(64)]);
      }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });
});
