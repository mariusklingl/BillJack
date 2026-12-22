// Integration test against a real PostgreSQL (Testcontainers): what the database itself
// guarantees for corrections of invoices (migration 0017_corrections_guards) – a finalized
// correction credits, all corrections together never credit more than the invoice, a
// cancellation reverses the whole invoice once, and the invoice's open amount and status follow.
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

async function insertFile(workspaceId: string): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, (c) =>
    c.query(
      `insert into files (id, workspace_id, sha256, size_bytes, mime, storage_key, original_name)
       values ($1, $2, $3, 1200, 'application/pdf', $4, 'dokument.pdf')`,
      [id, workspaceId, SHA, `test/${id}`],
    ),
  );
  return id;
}

const FINALIZE = `update invoices set
    status = $5, number = $2, finalized_at = now(), invoice_date = '2027-06-14',
    service_date = '2027-06-10',
    recipient = '{"name":"Tischlerei Holzwerk GmbH"}'::jsonb,
    issuer = '{"name":"Nordlicht Webstudio"}'::jsonb, tax_mode = 'small_business',
    header_text_resolved = '', footer_text_resolved = '',
    net_cents = $4, gross_cents = $4, open_cents = $6,
    pdf_file_id = $3, pdf_sha256 = '${SHA}', retain_until = '2035-12-31'
  where id = $1`;

let sequence = 0;
const nextNumber = (prefix: string): string => {
  sequence += 1;
  return `${prefix}-${String(5000 + sequence)}`;
};

/** A finalized invoice of 255,00 € with one item (3 × 85,00 €) at position 1. */
async function insertInvoice(workspaceId: string, grossCents = 25500): Promise<string> {
  const id = uuidv7();
  const fileId = await insertFile(workspaceId);
  await inWorkspace(workspaceId, async (c) => {
    await c.query(
      "insert into invoices (id, workspace_id, subject) values ($1, $2, 'Website-Pflege Juni')",
      [id, workspaceId],
    );
    await c.query(
      `insert into invoice_items
         (id, workspace_id, invoice_id, position, name, quantity, unit_price_cents, net_cents, gross_cents)
       values ($1, $2, $3, 1, 'Website-Pflege', 3, 8500, $4, $4)`,
      [uuidv7(), workspaceId, id, grossCents],
    );
    await c.query(FINALIZE, [id, nextNumber('RE'), fileId, grossCents, 'open', grossCents]);
  });
  return id;
}

interface CorrectionSpec {
  readonly kind?: 'cancellation' | 'partial';
  /** Negative. */
  readonly grossCents: number;
  /** Between `grossCents` and 0. */
  readonly openCents?: number;
  readonly position?: number;
}

/** A correction draft with one item; returns its ID. */
async function insertCorrectionDraft(
  workspaceId: string,
  invoiceId: string,
  spec: CorrectionSpec,
): Promise<string> {
  const id = uuidv7();
  await inWorkspace(workspaceId, async (c) => {
    await c.query(
      `insert into invoices (id, workspace_id, kind, corrects_invoice_id, correction_kind, correction_reason)
       values ($1, $2, 'correction', $3, $4, 'Leistung nicht erbracht')`,
      [id, workspaceId, invoiceId, spec.kind ?? 'partial'],
    );
    await c.query(
      `insert into invoice_items
         (id, workspace_id, invoice_id, position, name, quantity, unit_price_cents, net_cents, gross_cents)
       values ($1, $2, $3, $4, 'Website-Pflege', -1, 8500, $5, $5)`,
      [uuidv7(), workspaceId, id, spec.position ?? 1, spec.grossCents],
    );
  });
  return id;
}

const finalizeCorrection = async (workspaceId: string, id: string, spec: CorrectionSpec) => {
  const fileId = await insertFile(workspaceId);
  const open = spec.openCents ?? 0;
  await inWorkspace(workspaceId, (c) =>
    c.query(FINALIZE, [
      id,
      nextNumber('RK'),
      fileId,
      spec.grossCents,
      open === 0 ? 'paid' : 'open',
      open,
    ]),
  );
};

/** Draft + finalize in one go. */
async function correct(workspaceId: string, invoiceId: string, spec: CorrectionSpec) {
  const id = await insertCorrectionDraft(workspaceId, invoiceId, spec);
  await finalizeCorrection(workspaceId, id, spec);
  return id;
}

const setInvoice = (workspaceId: string, id: string, status: string, openCents: number) =>
  inWorkspace(workspaceId, (c) =>
    c.query('update invoices set status = $2, open_cents = $3 where id = $1', [
      id,
      status,
      openCents,
    ]),
  );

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

describe('a finalized correction', () => {
  it('R-KOR-05: credits – its total is negative, its open amount between that total and 0', async () => {
    const invoice = await insertInvoice(workspaceA);
    const positive = await insertCorrectionDraft(workspaceA, invoice, { grossCents: 0 });
    await expect(
      finalizeCorrection(workspaceA, positive, { grossCents: 100 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(finalizeCorrection(workspaceA, positive, { grossCents: 0 })).rejects.toMatchObject(
      { code: IMMUTABLE },
    );
    await expect(
      finalizeCorrection(workspaceA, positive, { grossCents: -8500, openCents: -8501 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      finalizeCorrection(workspaceA, positive, { grossCents: -8500, openCents: 1 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      finalizeCorrection(workspaceA, positive, { grossCents: -8500, openCents: -8500 }),
    ).resolves.toBeUndefined();
  });

  it('R-KOR-05: lets a refund lower what is owed back, never past 0 or the total', async () => {
    const invoice = await insertInvoice(workspaceA);
    const id = await correct(workspaceA, invoice, { grossCents: -8500, openCents: -8500 });
    await expect(setInvoice(workspaceA, id, 'partially_paid', -3000)).resolves.toBeDefined();
    await expect(setInvoice(workspaceA, id, 'paid', 1)).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(setInvoice(workspaceA, id, 'open', -8501)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(setInvoice(workspaceA, id, 'paid', 0)).resolves.toBeDefined();
  });

  it('R-KOR-02: is immutable – content, items and the row itself', async () => {
    const invoice = await insertInvoice(workspaceA);
    const id = await correct(workspaceA, invoice, { grossCents: -8500 });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query("update invoices set correction_reason = 'Anders' where id = $1", [id]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update invoices set gross_cents = -100, net_cents = -100 where id = $1', [id]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query('update invoice_items set net_cents = -1, gross_cents = -1 where invoice_id = $1', [
          id,
        ]),
      ),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      inWorkspace(workspaceA, (c) => c.query('delete from invoices where id = $1', [id])),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('all corrections of an invoice', () => {
  it('R-KOR-04: credit at most the invoice total', async () => {
    const invoice = await insertInvoice(workspaceA);
    await correct(workspaceA, invoice, { grossCents: -17000 });
    const second = await insertCorrectionDraft(workspaceA, invoice, { grossCents: -8501 });
    await expect(
      finalizeCorrection(workspaceA, second, { grossCents: -8501 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      finalizeCorrection(workspaceA, second, { grossCents: -8500 }),
    ).resolves.toBeUndefined();
  });

  it('R-KOR-03: a cancellation reverses exactly the whole invoice', async () => {
    const invoice = await insertInvoice(workspaceA);
    const partial = await insertCorrectionDraft(workspaceA, invoice, {
      kind: 'cancellation',
      grossCents: -8500,
    });
    await expect(
      finalizeCorrection(workspaceA, partial, { kind: 'cancellation', grossCents: -8500 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      correct(workspaceA, invoice, { kind: 'cancellation', grossCents: -25500 }),
    ).resolves.toBeDefined();
  });

  it('R-KOR-03, R-KOR-07: no cancellation after another correction, no second cancellation', async () => {
    const corrected = await insertInvoice(workspaceA);
    await correct(workspaceA, corrected, { grossCents: -8500 });
    await expect(
      correct(workspaceA, corrected, { kind: 'cancellation', grossCents: -25500 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });

    const cancelled = await insertInvoice(workspaceA);
    await correct(workspaceA, cancelled, { kind: 'cancellation', grossCents: -25500 });
    await expect(
      correct(workspaceA, cancelled, { kind: 'cancellation', grossCents: -25500 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-KOR-01: cannot correct a correction or another workspace’s invoice', async () => {
    const invoice = await insertInvoice(workspaceA);
    const correction = await correct(workspaceA, invoice, { grossCents: -8500 });
    await expect(
      insertCorrectionDraft(workspaceA, correction, { grossCents: -100 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    const foreign = await insertInvoice(workspaceB);
    await expect(
      insertCorrectionDraft(workspaceA, foreign, { grossCents: -100 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('the corrected invoice', () => {
  it('R-KOR-05: keeps its open amount within what corrections left of it', async () => {
    const invoice = await insertInvoice(workspaceA);
    await correct(workspaceA, invoice, { grossCents: -8500 });
    await expect(setInvoice(workspaceA, invoice, 'partially_paid', 17001)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(setInvoice(workspaceA, invoice, 'open', 17000)).resolves.toBeDefined();
  });

  it('R-KOR-03: is cancelled exactly when corrections credit all of it', async () => {
    const uncorrected = await insertInvoice(workspaceA);
    await expect(setInvoice(workspaceA, uncorrected, 'cancelled', 0)).rejects.toMatchObject({
      code: IMMUTABLE,
    });

    const invoice = await insertInvoice(workspaceA);
    await correct(workspaceA, invoice, { kind: 'cancellation', grossCents: -25500 });
    await expect(setInvoice(workspaceA, invoice, 'paid', 0)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(setInvoice(workspaceA, invoice, 'cancelled', 1)).rejects.toMatchObject({
      code: IMMUTABLE,
    });
    await expect(setInvoice(workspaceA, invoice, 'cancelled', 0)).resolves.toBeDefined();
  });
});

describe('items of a correction', () => {
  it('R-KOR-04: credit – an item with a positive amount is refused', async () => {
    const invoice = await insertInvoice(workspaceA);
    await expect(
      insertCorrectionDraft(workspaceA, invoice, { grossCents: 100 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });

  it('R-KOR-01: name an item of the invoice by its position', async () => {
    const invoice = await insertInvoice(workspaceA);
    await expect(
      insertCorrectionDraft(workspaceA, invoice, { grossCents: -100, position: 2 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertCorrectionDraft(workspaceA, invoice, { grossCents: -100, position: 1 }),
    ).resolves.toBeDefined();
  });
});

describe('items of a correction of a taken-over invoice', () => {
  /** A finalized legacy invoice: only its gross amount, no items. */
  async function insertLegacyInvoice(workspaceId: string): Promise<string> {
    const id = uuidv7();
    const fileId = await insertFile(workspaceId);
    await inWorkspace(workspaceId, async (c) => {
      await c.query(
        "insert into invoices (id, workspace_id, subject, legacy) values ($1, $2, 'Website-Relaunch', true)",
        [id, workspaceId],
      );
      await c.query(FINALIZE, [id, nextNumber('ALT'), fileId, 100000, 'open', 100000]);
    });
    return id;
  }

  it('R-KOR-03: the one collective item at position 1 stands for the whole – nothing else', async () => {
    const legacy = await insertLegacyInvoice(workspaceA);
    await expect(
      insertCorrectionDraft(workspaceA, legacy, { grossCents: -100, position: 2 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
    await expect(
      insertCorrectionDraft(workspaceA, legacy, {
        kind: 'cancellation',
        grossCents: -100000,
        position: 1,
      }),
    ).resolves.toBeDefined();
    // An invoice that is no legacy one still needs an item at that position.
    const empty = uuidv7();
    const fileId = await insertFile(workspaceA);
    await inWorkspace(workspaceA, async (c) => {
      await c.query(
        "insert into invoices (id, workspace_id, subject) values ($1, $2, 'Website-Pflege')",
        [empty, workspaceA],
      );
      await c.query(FINALIZE, [empty, nextNumber('RE'), fileId, 0, 'paid', 0]);
    });
    await expect(
      insertCorrectionDraft(workspaceA, empty, { grossCents: -100, position: 1 }),
    ).rejects.toMatchObject({ code: IMMUTABLE });
  });
});

describe('missing values', () => {
  it('R-KOR-01: a correction without its kind or its invoice is refused (NULL)', async () => {
    const invoice = await insertInvoice(workspaceA);
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into invoices (id, workspace_id, kind, corrects_invoice_id, correction_kind)
           values ($1, $2, 'correction', $3, null)`,
          [uuidv7(), workspaceA, invoice],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
    await expect(
      inWorkspace(workspaceA, (c) =>
        c.query(
          `insert into invoices (id, workspace_id, kind, corrects_invoice_id, correction_kind)
           values ($1, $2, 'correction', null, 'partial')`,
          [uuidv7(), workspaceA],
        ),
      ),
    ).rejects.toMatchObject({ code: CHECK_VIOLATION });
  });
});
