// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for invoices – a draft is free, a finalized invoice and its items are locked
// (R-RE-04, R-GOBD-01), and one workspace never reaches another one's documents.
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

async function insertDraft(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      "insert into invoices (id, workspace_id, subject) values ($1, $2, 'Website-Pflege Juni')",
      [id, workspaceId],
    ),
  );
  return id;
}

const insertItem = (client: pg.Client, workspaceId: string, invoiceId: string, position: number) =>
  client.query(
    `insert into invoice_items
       (id, workspace_id, invoice_id, position, name, quantity, unit_price_cents, net_cents, gross_cents)
     values ($1, $2, $3, $4, 'Website-Pflege', 3, 8500, 25500, 25500)`,
    [uuidv7(), workspaceId, invoiceId, position],
  );

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
       values ($1, $2, $3, 1200, 'application/pdf', $4, 'rechnung.pdf')`,
      [id, workspaceId, 'a'.repeat(64), `test/${id}`],
    ),
  );
  return id;
}

const FINALIZE = `update invoices set
    status = 'open', number = $2, finalized_at = now(), invoice_date = '2027-06-14',
    service_period_start = '2027-06-01', service_period_end = '2027-06-30',
    recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
    issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
    header_text_resolved = 'Guten Tag,', footer_text_resolved = '',
    net_cents = 25500, gross_cents = 25500, open_cents = 25500,
    pdf_file_id = $3, pdf_sha256 = $4, retain_until = '2035-12-31'
  where id = $1`;

/** A draft with one item, finalized the way the service does it. */
async function insertFinalized(workspaceId: string, number: string): Promise<string> {
  const id = await insertDraft(workspaceId);
  const fileId = await insertFile(workspaceId);
  await inWorkspace(workspaceId, async (c) => {
    await insertItem(c, workspaceId, id, 1);
    await c.query(FINALIZE, [id, number, fileId, 'a'.repeat(64)]);
  });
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

describe('a draft', () => {
  it('R-RE-01: can be changed and deleted, with its items', async () => {
    const id = await insertDraft(workspaceA);
    await inWorkspace(workspaceA, async (c) => {
      await insertItem(c, workspaceA, id, 1);
      await c.query("update invoice_items set name = 'Wartung' where invoice_id = $1", [id]);
      await c.query("update invoices set subject = 'Neu', revision = revision + 1 where id = $1", [
        id,
      ]);
      await c.query('delete from invoice_items where invoice_id = $1', [id]);
      await c.query('delete from invoices where id = $1', [id]);
    });
    const left = await inWorkspace(workspaceA, (c) =>
      c.query('select 1 from invoices where id = $1', [id]),
    );
    expect(left.rowCount).toBe(0);
  });

  it('R-NUM-01: has no number, no open amount and no PDF', async () => {
    const id = await insertDraft(workspaceA);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set number = 'RE-1001' where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update invoices set open_cents = 100 where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('R-RE-03: cannot be finalized without number, snapshots, service date and PDF', async () => {
    const id = await insertDraft(workspaceA);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set status = 'open', finalized_at = now() where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set status = 'open' where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('a finalized invoice', () => {
  it('R-RE-04: refuses every change of its content', async () => {
    const id = await insertFinalized(workspaceA, 'RE-2001');
    for (const change of [
      "subject = 'Anders'",
      "header_text = 'Hallo {{contact.name}}'",
      "footer_text_resolved = 'Zahlbar sofort'",
      'gross_cents = 1',
      "number = 'RE-9999'",
      "invoice_date = '2027-01-01'",
      `recipient = '{"name":"Jemand anders"}'::jsonb`,
      "pdf_sha256 = repeat('b', 64)",
      'finalized_at = now()',
      'revision = revision + 1',
      "retain_until = '2028-12-31'",
    ]) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          c.query(`update invoices set ${change} where id = $1`, [id]),
        ),
        change,
      ).rejects.toMatchObject({ code: IMMUTABLE });
    }
  });

  it('R-RE-04: cannot be deleted or turned back into a draft', async () => {
    const id = await insertFinalized(workspaceA, 'RE-2002');
    await expect(
      inWorkspace(workspaceA, (c) => c.query('delete from invoices where id = $1', [id])),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set status = 'draft' where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('R-RE-04: locks its items against insert, update and delete', async () => {
    const id = await insertFinalized(workspaceA, 'RE-2003');
    await expect(
      inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 2)),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update invoice_items set unit_price_cents = 1 where invoice_id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('delete from invoice_items where invoice_id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-RE-07, R-RE-09: lets the payment state and the first sending change, within limits', async () => {
    const id = await insertFinalized(workspaceA, 'RE-2004');
    await inWorkspace(workspaceA, async (c) => {
      await c.query(
        "update invoices set status = 'partially_paid', open_cents = 10000 where id = $1",
        [id],
      );
      await c.query('update invoices set first_sent_at = now() where id = $1', [id]);
      await c.query("update invoices set status = 'paid', open_cents = 0 where id = $1", [id]);
    });
    // more open than the total, "paid" with a rest, a second "first" sending
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update invoices set open_cents = 25501 where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update invoices set open_cents = -1 where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set status = 'paid', open_cents = 5 where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set first_sent_at = now() + interval '1 day' where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-NUM-02: keeps its number unique per kind in the workspace; another workspace may use it', async () => {
    await insertFinalized(workspaceA, 'RE-2005');
    await expect(insertFinalized(workspaceA, 'RE-2005')).rejects.toMatchObject({
      code: UNIQUE_VIOLATION,
    });
    await expect(insertFinalized(workspaceB, 'RE-2005')).resolves.toBeTypeOf('string');
  });

  it('refuses TRUNCATE on invoices and items, even for the owner of the tables', async () => {
    const owner = new pg.Client({ connectionString: database.migratorUrl });
    await owner.connect();
    try {
      await expect(owner.query('truncate invoice_items')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
      await expect(owner.query('truncate invoices cascade')).rejects.toMatchObject({
        code: IMMUTABLE,
      });
    } finally {
      await owner.end();
    }
  });
});

describe('missing values', () => {
  // A CHECK passes when its expression is NULL – these rows slipped through before 0014.
  it('a discount has type and value, or neither', async () => {
    const id = await insertDraft(workspaceA);
    for (const change of [
      "total_discount_type = 'percent'",
      "total_discount_type = 'amount'",
      'total_discount_value = 500',
    ]) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          c.query(`update invoices set ${change} where id = $1`, [id]),
        ),
        change,
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
    await inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, id, 1));
    for (const change of ["discount_type = 'percent'", 'discount_value = 500']) {
      await expect(
        inWorkspace(workspaceA, (c) =>
          c.query(`update invoice_items set ${change} where invoice_id = $1`, [id]),
        ),
        change,
      ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    }
  });

  it('R-RE-03: a finalized invoice carries the hash of its PDF', async () => {
    const id = await insertDraft(workspaceA);
    const fileId = await insertFile(workspaceA);
    await expect(
      inWorkspace(workspaceA, async (c) => {
        await insertItem(c, workspaceA, id, 1);
        await c.query(FINALIZE, [id, 'RE-2090', fileId, null]);
      }),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('R-KOR-01: a correction says which kind it is', async () => {
    const origin = await insertFinalized(workspaceA, 'RE-2091');
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into invoices (id, workspace_id, kind, corrects_invoice_id)
           values ($1, $2, 'correction', $3)`,
          [uuidv7(), workspaceA, origin],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});

describe('items', () => {
  it('R-KU-01: carry no tax in the small-business code, and net + tax = gross', async () => {
    const id = await insertDraft(workspaceA);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into invoice_items
             (id, workspace_id, invoice_id, position, name, quantity, unit_price_cents, net_cents, tax_cents, gross_cents)
           values ($1, $2, $3, 1, 'Website-Pflege', 1, 10000, 10000, 1900, 11900)`,
          [uuidv7(), workspaceA, id],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });

  it('keep the position unique within an invoice', async () => {
    const id = await insertDraft(workspaceA);
    await expect(
      inWorkspace(workspaceA, async (c) => {
        await insertItem(c, workspaceA, id, 1);
        await insertItem(c, workspaceA, id, 1);
      }),
    ).rejects.toMatchObject({ code: UNIQUE_VIOLATION });
  });
});

describe('workspace isolation', () => {
  it('shows a workspace only its own invoices and items', async () => {
    const mine = await insertFinalized(workspaceB, 'RE-3001');
    const seen = await inWorkspace(workspaceA, (c) =>
      c.query('select id from invoices where id = $1', [mine]),
    );
    expect(seen.rowCount).toBe(0);
    const items = await inWorkspace(workspaceA, (c) =>
      c.query('select id from invoice_items where invoice_id = $1', [mine]),
    );
    expect(items.rowCount).toBe(0);
  });

  it('refuses an item that points to an invoice of another workspace', async () => {
    const foreign = await insertDraft(workspaceB);
    await expect(
      inWorkspace(workspaceA, (c) => insertItem(c, workspaceA, foreign, 1)),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('corrections', () => {
  const insertCorrection = (workspaceId: string, correctsId: string | null) =>
    inWorkspace(workspaceId, (c) =>
      c.query(
        `insert into invoices (id, workspace_id, kind, corrects_invoice_id, correction_kind)
         values ($1, $2, 'correction', $3, 'cancellation')`,
        [uuidv7(), workspaceId, correctsId],
      ),
    );

  it('R-KOR-01: name a finalized invoice of the same workspace', async () => {
    const finalized = await insertFinalized(workspaceA, 'RE-4001');
    await expect(insertCorrection(workspaceA, finalized)).resolves.toBeDefined();

    const draft = await insertDraft(workspaceA);
    await expect(insertCorrection(workspaceA, draft)).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(insertCorrection(workspaceA, null)).rejects.toMatchObject({
      code: CHECK_VIOLATION,
    });
    const foreign = await insertFinalized(workspaceB, 'RE-4002');
    await expect(insertCorrection(workspaceA, foreign)).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-KOR-01: an invoice never names another invoice', async () => {
    const finalized = await insertFinalized(workspaceA, 'RE-4003');
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          'insert into invoices (id, workspace_id, corrects_invoice_id) values ($1, $2, $3)',
          [uuidv7(), workspaceA, finalized],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});
