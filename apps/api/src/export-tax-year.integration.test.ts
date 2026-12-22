// The export for the tax adviser holds what carries the EÜR of the year (SET-12, R-GOBD-02,
// R-GOBD-06): the EÜR counts what flowed in the year (R-EUR-01), so an invoice of December paid
// in January belongs to the export of January's year – with its PDF, its customer, the bank line
// and the category tables. No row of the archive points at a row the archive lacks. Real
// PostgreSQL; invented data only. The testbed's clock stands at 2027-03-05.
import {
  exportDownloadTicketSchema,
  exportJobSchema,
  exportManifestSchema,
  type ExportManifest,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { getTableConfig, PgTable, type AnyPgTable } from 'drizzle-orm/pg-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createCustomer,
  createLine,
  finalizedInvoice,
  setUpCompany,
  startExportBed,
  type ExportBed,
} from './export-bed.ts';
import { readZip } from './modules/export/public.ts';

let t: ExportBed;
let invoiceId: string;
let lineId: string;
let customerId: string;
let directLineId: string;
let bankFeesId: string;

async function categoryIdOf(key: string): Promise<string> {
  const response = await t.request('GET', '/categories', { session: t.sessions.owner });
  const body = (await response.json()) as { items: Array<{ id: string; key: string | null }> };
  const found = body.items.find((category) => category.key === key);
  if (!found) throw new Error(`no category ${key}`);
  return found.id;
}

async function expectCreated(response: Response): Promise<void> {
  if (response.status !== 201 && response.status !== 200) {
    throw new Error(`expected 201, got ${String(response.status)}: ${await response.text()}`);
  }
}

beforeAll(async () => {
  t = await startExportBed();
  await setUpCompany(t);
  customerId = await createCustomer(t);
  // An invoice of 20.12.2025 over 480 €, paid on 08.01.2026: income of 2026.
  const invoice = await finalizedInvoice(t, customerId, 480_00, '2025-12-20');
  invoiceId = invoice.id;
  lineId = await createLine(t, { amountCents: 480_00, bookingDate: '2026-01-08' });
  await expectCreated(
    await t.request('POST', '/allocation/allocations', {
      session: t.sessions.owner,
      body: {
        transactionId: lineId,
        targets: [{ type: 'invoice', id: invoiceId, amountCents: 480_00 }],
      },
    }),
  );
  // Bank fees of March 2026, booked straight on a category.
  bankFeesId = await categoryIdOf('bank_fees');
  directLineId = await createLine(t, { amountCents: -9_90, bookingDate: '2026-03-31' });
  await expectCreated(
    await t.request('POST', '/allocation/allocations/direct', {
      session: t.sessions.owner,
      body: { transactionId: directLineId, categoryId: bankFeesId },
    }),
  );
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

interface Archive {
  readonly manifest: ExportManifest;
  readonly rowsOf: (name: string) => Array<Record<string, unknown>>;
}

async function archiveOf(path: string, body: unknown): Promise<Archive> {
  const created = await t.call('POST', path, { session: t.sessions.owner, body });
  const job = exportJobSchema.parse(await created.json());
  await t.settle();
  const ticket = exportDownloadTicketSchema.parse(
    await (
      await t.call('POST', `/jobs/${job.id}/ticket`, { session: t.sessions.owner, body: {} })
    ).json(),
  );
  const response = await t.request('POST', ticket.url.replace('/api/v1', ''), {
    session: t.sessions.owner,
    body: {},
  });
  const entries = readZip(new Uint8Array(await response.arrayBuffer()));
  const text = (name: string) => {
    const found = entries.find((entry) => entry.name === name);
    return found ? Buffer.from(found.bytes).toString('utf8') : '';
  };
  const manifest = exportManifestSchema.parse(JSON.parse(text('manifest.json')));
  return {
    manifest,
    rowsOf: (name) => {
      const table = manifest.tables.find((candidate) => candidate.name === name);
      return table ? (JSON.parse(text(table.json.path)) as Array<Record<string, unknown>>) : [];
    },
  };
}

/** Every table of the database schema by its name. */
const TABLES = new Map<string, AnyPgTable>();
for (const value of Object.values(schema) as unknown[]) {
  if (value instanceof PgTable) TABLES.set(getTableConfig(value).name, value as AnyPgTable);
}

/** The single-column references of a table to the `id` of another (`workspace_id` aside). */
function referencesOf(table: AnyPgTable): Array<{ column: string; target: string }> {
  const out: Array<{ column: string; target: string }> = [];
  for (const key of getTableConfig(table).foreignKeys) {
    const reference = key.reference();
    reference.columns.forEach((column, index) => {
      if (column.name === 'workspace_id') return;
      if (reference.foreignColumns[index]?.name !== 'id') return;
      out.push({ column: column.name, target: getTableConfig(reference.foreignTable).name });
    });
  }
  return out;
}

describe('SET-12: the export of a tax year holds what carries its EÜR', () => {
  it('R-GOBD-02: the invoice of 2025 paid in 2026, its PDF and its bank line are in the export of 2026', async () => {
    const { manifest, rowsOf } = await archiveOf('/tax-year', { year: 2026 });
    const invoice = rowsOf('invoices').find((row) => row['id'] === invoiceId);
    expect(invoice?.['invoice_date']).toBe('2025-12-20');
    expect(rowsOf('invoice_items').map((row) => row['invoice_id'])).toContain(invoiceId);
    expect(manifest.files.map((file) => file.id)).toContain(invoice?.['pdf_file_id']);
    expect(rowsOf('transactions').map((row) => row['id'])).toEqual(
      expect.arrayContaining([lineId, directLineId]),
    );
    expect(rowsOf('contacts').map((row) => row['id'])).toEqual([customerId]);
    expect(rowsOf('payment_accounts').length).toBe(2);
  });

  it('R-GOBD-06: the categories come whole, with the EÜR line of each', async () => {
    const { rowsOf } = await archiveOf('/tax-year', { year: 2026 });
    const categories = rowsOf('categories');
    expect(categories.map((row) => row['id'])).toContain(bankFeesId);
    expect(categories.length).toBeGreaterThan(20);
    expect(categories.find((row) => row['id'] === bankFeesId)?.['euer_position']).toEqual(
      expect.any(String),
    );
  });

  it('R-GOBD-06: no row of the export of 2026 points at a row the archive lacks', async () => {
    const full = await archiveOf('/full', {});
    const exportable = new Set(full.manifest.tables.map((table) => table.name));
    const { manifest, rowsOf } = await archiveOf('/tax-year', { year: 2026 });
    const fileIds = new Set(manifest.files.map((file) => file.id));
    const present = new Map<string, Set<unknown>>();
    for (const table of manifest.tables) {
      present.set(table.name, new Set(rowsOf(table.name).map((row) => row['id'])));
    }
    const dangling: string[] = [];
    let checked = 0;
    for (const table of manifest.tables) {
      const dbTable = TABLES.get(table.name);
      expect(dbTable, table.name).toBeDefined();
      if (!dbTable) continue;
      for (const reference of referencesOf(dbTable)) {
        if (reference.target !== 'files' && !exportable.has(reference.target)) continue;
        for (const row of rowsOf(table.name)) {
          const value = row[reference.column];
          if (value === null || value === undefined) continue;
          checked += 1;
          const found =
            reference.target === 'files'
              ? typeof value === 'string' && fileIds.has(value)
              : (present.get(reference.target)?.has(value) ?? false);
          if (!found) dangling.push(`${table.name}.${reference.column} → ${reference.target}`);
        }
      }
    }
    expect(dangling).toEqual([]);
    expect(checked).toBeGreaterThan(5);
  });
});
