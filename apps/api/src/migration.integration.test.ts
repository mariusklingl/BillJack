// Acceptance of the data takeover (MIG-01 … MIG-05, R-NUM-05): contacts and
// products from a CSV file with a column mapping, old invoices with their PDF, start values of the
// number ranges. Invented data only; the files are made here, nothing real is read.
import {
  importAnalysisSchema,
  importReportSchema,
  legacyInvoiceResultSchema,
  migrationFileUnreadableDetailsSchema,
  migrationMappingInvalidDetailsSchema,
  migrationSequenceInUseDetailsSchema,
  migrationSummarySchema,
  startNumberStateSchema,
  type ImportMapping,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createCustomer,
  finalizedInvoice,
  setUpCompany,
  startExportBed,
  type ExportBed,
} from './export-bed.ts';

let t: ExportBed;

const PDF = new Uint8Array(
  Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'),
);

async function body<T = Record<string, unknown>>(response: Response, status: number): Promise<T> {
  expect(response.status, await response.clone().text()).toBe(status);
  return (await response.json()) as T;
}

async function errorOf(response: Response, status: number) {
  return (
    await body<{ error: { code: string; details?: Record<string, unknown> } }>(response, status)
  ).error;
}

const file = (text: string, name = 'daten.csv'): File =>
  new File([text], name, { type: 'text/csv' });

function form(entries: Record<string, string | File>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(entries)) data.append(key, value);
  return data;
}

const post = (path: string, data: FormData, session = t.sessions.owner) =>
  t.request('POST', `/migration${path}`, { session, form: data });

const withoutEmpty = (entries: Record<string, string | File>): Record<string, string | File> =>
  Object.fromEntries(Object.entries(entries).filter(([, value]) => value !== ''));

const layout = { encoding: 'utf-8', delimiter: ';', headerRow: 1, footerRows: 0 } as const;

const contactMapping = (fields: Record<string, number[]>): ImportMapping => ({
  file: layout,
  dateFormat: 'DD.MM.YYYY',
  decimalSeparator: ',',
  fields,
});

const CONTACTS_CSV = [
  'Nr;Firma;Vorname;Nachname;Straße;PLZ;Ort;E-Mail;USt-IdNr',
  'K-77;Tischlerei Holzwerk GmbH;;;Werftstraße 8;24143;Kiel;einkauf@holzwerk.example;DE123456789',
  ';;Anna;Beispiel;Hafenweg 1;24103;Kiel;anna@beispiel.example;',
  'K-78;;Bernd;Muster;;;;kaputt;',
  ';;;;;;;;',
  'K-77;Doppelt GmbH;;;;;;;',
  ';Strandkorb AG;;;Seestraße 2;;Kiel;;',
].join('\n');

const CONTACT_FIELDS = {
  number: [0],
  organizationName: [1],
  firstName: [2],
  lastName: [3],
  street: [4],
  zip: [5],
  city: [6],
  email: [7],
  vatId: [8],
};

const counts = async () =>
  t.inA(async (ctx) => ({
    contacts: (await ctx.db.select({ id: schema.contacts.id }).from(schema.contacts)).length,
    products: (await ctx.db.select({ id: schema.products.id }).from(schema.products)).length,
    runs: (await ctx.db.select({ id: schema.importRuns.id }).from(schema.importRuns)).length,
    invoices: (await ctx.db.select({ id: schema.invoices.id }).from(schema.invoices)).length,
  }));

beforeAll(async () => {
  t = await startExportBed();
  await setUpCompany(t);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('the file is read and a mapping is proposed', () => {
  it('MIG-01: layout, header, example lines and a proposal for the mapping', async () => {
    const analysis = importAnalysisSchema.parse(
      await body(await post('/analyze', form({ kind: 'contacts', file: file(CONTACTS_CSV) })), 200),
    );
    expect(analysis.layout).toEqual(layout);
    expect(analysis.header).toHaveLength(9);
    expect(analysis.rowCount).toBe(5);
    expect(analysis.samples).toHaveLength(5);
    expect(analysis.suggestion.fields).toMatchObject({
      number: [0],
      organizationName: [1],
      firstName: [2],
      lastName: [3],
      street: [4],
      zip: [5],
      city: [6],
      email: [7],
    });
    expect(analysis.sha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('MIG-01: an empty file, a file without a header, one that is too long are named', async () => {
    const unreadable = async (text: string) => {
      const error = await errorOf(
        await post('/analyze', form({ kind: 'contacts', file: file(text) })),
        422,
      );
      expect(error.code).toBe('MIGRATION_FILE_UNREADABLE');
      return migrationFileUnreadableDetailsSchema.parse(error.details);
    };
    expect(await unreadable('')).toEqual({ reason: 'header_missing' });
    expect(await unreadable('Nr;Name\n')).toEqual({ reason: 'empty' });
    const many = `Nr;Name\n${Array.from({ length: 5001 }, (_, i) => `${i};x`).join('\n')}`;
    expect(await unreadable(many)).toEqual({ reason: 'too_many_rows' });
  });
});

describe('contacts', () => {
  it('MIG-01: the dry run reads every line and writes nothing', async () => {
    const before = await counts();
    const report = importReportSchema.parse(
      await body(
        await post(
          '/preview',
          form({
            kind: 'contacts',
            file: file(CONTACTS_CSV),
            mapping: JSON.stringify(contactMapping(CONTACT_FIELDS)),
          }),
        ),
        200,
      ),
    );
    expect(report.dryRun).toBe(true);
    expect(report.runId).toBeNull();
    expect(report.totals).toEqual({ rows: 5, create: 2, duplicate: 1, invalid: 2 });
    const reasons = Object.fromEntries(report.lines.map((line) => [line.line, line.reason]));
    expect(reasons).toMatchObject({
      4: 'email_invalid',
      6: 'duplicate_in_file',
      7: 'address_incomplete',
    });
    expect(await counts()).toEqual(before);
  });

  it('MIG-01: the import creates the contacts; a second run over the same file creates nothing', async () => {
    const data = () =>
      form({
        kind: 'contacts',
        file: file(CONTACTS_CSV),
        mapping: JSON.stringify(contactMapping(CONTACT_FIELDS)),
      });
    const before = await counts();
    const first = importReportSchema.parse(await body(await post('/import', data()), 201));
    expect(first.dryRun).toBe(false);
    expect(first.totals).toEqual({ rows: 5, create: 2, duplicate: 1, invalid: 2 });
    expect(first.runId).not.toBeNull();
    const afterFirst = await counts();
    expect(afterFirst.contacts).toBe(before.contacts + 2);
    expect(afterFirst.runs).toBe(before.runs + 1);

    const stored = await t.inA((ctx) =>
      ctx.db.select().from(schema.contacts).where(eq(schema.contacts.number, 'K-77')),
    );
    expect(stored[0]).toMatchObject({
      kind: 'organization',
      organizationName: 'Tischlerei Holzwerk GmbH',
      vatId: 'DE123456789',
    });
    // The person without a number got one of the range.
    const person = await t.inA((ctx) =>
      ctx.db.select().from(schema.contacts).where(eq(schema.contacts.lastName, 'Beispiel')),
    );
    expect(person[0]?.number).toMatch(/^K-\d+$/u);
    expect(person[0]?.kind).toBe('person');

    const second = importReportSchema.parse(await body(await post('/import', data()), 201));
    expect(second.totals).toEqual({ rows: 5, create: 0, duplicate: 3, invalid: 2 });
    expect(
      second.lines.filter((line) => line.outcome === 'duplicate').map((l) => l.reason),
    ).toEqual(expect.arrayContaining(['number_exists', 'same_name_exists']));
    expect((await counts()).contacts).toBe(afterFirst.contacts);
  });

  it('docs/security.md §6: the report holds line numbers and reasons – never a name from the file', async () => {
    const run = await t.inA((ctx) => ctx.db.select().from(schema.importRuns));
    const text = JSON.stringify(run);
    for (const secret of ['Holzwerk', 'Beispiel', 'kaputt', 'holzwerk.example', 'DE123456789']) {
      expect(text.includes(secret), secret).toBe(false);
    }
    // And the audit log: names are not in it, either.
    const audit = JSON.stringify(await t.inA((ctx) => ctx.db.select().from(schema.auditLog)));
    expect(audit.includes('kaputt')).toBe(false);
  });

  it('MIG-01: a mapping that misses what is needed, or points outside the header, is refused', async () => {
    const refused = async (fields: Record<string, number[]>) => {
      const error = await errorOf(
        await post(
          '/preview',
          form({
            kind: 'contacts',
            file: file(CONTACTS_CSV),
            mapping: JSON.stringify(contactMapping(fields)),
          }),
        ),
        422,
      );
      expect(error.code).toBe('MIGRATION_MAPPING_INVALID');
      return migrationMappingInvalidDetailsSchema.parse(error.details).fields;
    };
    expect(await refused({ email: [7] })).toEqual(['name']);
    expect(await refused({ organizationName: [1], city: [99] })).toEqual(['city']);
    expect(await refused({ organizationName: [1], unknownField: [2] })).toEqual(['unknownField']);
  });

  it('docs/security.md §4: a cell that looks like a formula is data, kept as written', async () => {
    const csv = 'Firma\n=1+1\n';
    await post(
      '/import',
      form({
        kind: 'contacts',
        file: file(csv),
        mapping: JSON.stringify(contactMapping({ organizationName: [0] })),
      }),
    );
    const found = await t.inA((ctx) =>
      ctx.db.select().from(schema.contacts).where(eq(schema.contacts.organizationName, '=1+1')),
    );
    expect(found).toHaveLength(1);
  });
});

describe('products', () => {
  const CSV = [
    'Art.-Nr.;Bezeichnung;Einheit;Preis;Art',
    'A-1;Website-Pflege;Std.;85,00;Dienstleistung',
    ';Logo-Entwurf;Stk.;1.250,50;',
    'A-2;Kaffeetasse;Stk.;12,9;Artikel',
    'A-3;Kaputt;Stk.;abc;',
    'A-1;Doppelt;Stk.;1,00;',
    ';;;5,00;',
  ].join('\n');
  const FIELDS = { number: [0], name: [1], unit: [2], price: [3], kind: [4] };
  const data = () =>
    form({
      kind: 'products',
      file: file(CSV),
      mapping: JSON.stringify(contactMapping(FIELDS)),
    });

  it('MIG-02: prices become cents, a second run creates nothing', async () => {
    const dry = importReportSchema.parse(
      await body(
        await post(
          '/preview',
          form({
            kind: 'products',
            file: file(CSV),
            mapping: JSON.stringify(contactMapping(FIELDS)),
          }),
        ),
        200,
      ),
    );
    expect(dry.totals).toEqual({ rows: 6, create: 3, duplicate: 1, invalid: 2 });
    expect((await counts()).products).toBe(0);

    const first = importReportSchema.parse(await body(await post('/import', data()), 201));
    expect(first.totals.create).toBe(3);
    const products = await t.inA((ctx) => ctx.db.select().from(schema.products));
    const byName = Object.fromEntries(products.map((p) => [p.name, p]));
    expect(byName['Website-Pflege']).toMatchObject({ priceCents: 85_00, kind: 'service' });
    expect(byName['Logo-Entwurf']).toMatchObject({ priceCents: 1250_50 });
    expect(byName['Kaffeetasse']).toMatchObject({ priceCents: 12_90, kind: 'article' });

    const second = importReportSchema.parse(await body(await post('/import', data()), 201));
    expect(second.totals).toEqual({ rows: 6, create: 0, duplicate: 4, invalid: 2 });
    expect((await counts()).products).toBe(3);
  });
});

describe('old invoices', () => {
  const CSV = [
    'Rechnungsnr;Datum;Brutto;Offen;Kunde;Kundennr;PDF',
    'R-2025-001;15.03.2025;1.190,00;0,00;Tischlerei Holzwerk GmbH;K-77;r1.pdf',
    'R-2025-002;02.05.2025;500,00;200,00;Anna Beispiel;;r2.pdf',
    'R-2025-003;31.02.2025;10,00;10,00;Fehler;;',
    'R-2025-004;01.06.2025;10,00;20,00;Zu viel offen;;',
    'R-2025-002;02.05.2025;500,00;200,00;Anna Beispiel;;r2.pdf',
  ].join('\n');
  const FIELDS = {
    number: [0],
    invoiceDate: [1],
    gross: [2],
    open: [3],
    recipientName: [4],
    customerNumber: [5],
    pdfName: [6],
  };
  const legacyFields = (number: string, extra: Record<string, string | File> = {}) =>
    form(
      withoutEmpty({
        number,
        invoiceDate: '2025-03-15',
        grossCents: '119000',
        openCents: '0',
        recipientName: 'Tischlerei Holzwerk GmbH',
        customerNumber: 'K-77',
        file: new File([PDF], 'r1.pdf', { type: 'application/pdf' }),
        ...extra,
      }),
    );

  it('MIG-04: the list is read and checked line by line; the sums are shown', async () => {
    const report = importReportSchema.parse(
      await body(
        await post(
          '/preview',
          form({
            kind: 'legacy_invoices',
            file: file(CSV),
            mapping: JSON.stringify(contactMapping(FIELDS)),
          }),
        ),
        200,
      ),
    );
    expect(report.totals).toEqual({ rows: 5, create: 2, duplicate: 1, invalid: 2 });
    expect(report.legacyRows.map((row) => row.number)).toEqual(['R-2025-001', 'R-2025-002']);
    expect(report.openSumCents).toBe(200_00);
    expect(report.legacyRows[0]).toMatchObject({
      invoiceDate: '2025-03-15',
      grossCents: 1_190_00,
      pdfName: 'r1.pdf',
    });
    const reasons = Object.fromEntries(report.lines.map((line) => [line.line, line.reason]));
    expect(reasons).toMatchObject({
      4: 'date_invalid',
      5: 'open_exceeds_gross',
      6: 'duplicate_in_file',
    });
  });

  it('MIG-04: the dry run checks the number and writes nothing', async () => {
    const before = await counts();
    const result = legacyInvoiceResultSchema.parse(
      await body(
        await post('/legacy-invoices', legacyFields('R-2025-001', { dryRun: 'true' })),
        200,
      ),
    );
    expect(result).toEqual({ outcome: 'created', invoiceId: null, number: 'R-2025-001' });
    expect(await counts()).toEqual(before);
  });

  it('MIG-04: an old invoice is finalized and unchangeable, with its PDF, open amount and customer', async () => {
    const result = legacyInvoiceResultSchema.parse(
      await body(await post('/legacy-invoices', legacyFields('R-2025-001')), 201),
    );
    expect(result.outcome).toBe('created');
    const invoice = await t.inA(async (ctx) => {
      const [row] = await ctx.db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.id, result.invoiceId ?? ''));
      return row;
    });
    expect(invoice).toMatchObject({
      legacy: true,
      kind: 'invoice',
      number: 'R-2025-001',
      status: 'paid',
      grossCents: 119_000,
      openCents: 0,
      invoiceDate: '2025-03-15',
    });
    expect(invoice?.finalizedAt).not.toBeNull();
    expect(invoice?.pdfSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(invoice?.contactId).not.toBeNull();

    // The invoice list and the PDF route know it like any finalized invoice.
    const pdf = await t.request('GET', `/invoices/${result.invoiceId ?? ''}/pdf`, {
      session: t.sessions.owner,
    });
    expect(pdf.status).toBe(200);
    expect(new Uint8Array(await pdf.arrayBuffer())).toEqual(PDF);

    // R-RE-04: nothing but status and open amount can change – the database says no.
    await expect(
      t.inA((ctx) =>
        ctx.db
          .update(schema.invoices)
          .set({ grossCents: 1 })
          .where(eq(schema.invoices.id, result.invoiceId ?? '')),
      ),
    ).rejects.toMatchObject({ cause: { code: 'BJ001' } });
  });

  it('MIG-04: a number that exists is a duplicate – nothing is written the second time', async () => {
    const before = await counts();
    const again = legacyInvoiceResultSchema.parse(
      await body(await post('/legacy-invoices', legacyFields('R-2025-001')), 201),
    );
    expect(again.outcome).toBe('duplicate');
    const after = await counts();
    expect(after.invoices).toBe(before.invoices);
  });

  it('MIG-04: a partly paid old invoice is open with its rest; something that is no PDF is refused', async () => {
    const result = legacyInvoiceResultSchema.parse(
      await body(
        await post(
          '/legacy-invoices',
          legacyFields('R-2025-002', {
            grossCents: '50000',
            openCents: '20000',
            customerNumber: '',
          }),
        ),
        201,
      ),
    );
    const [row] = await t.inA((ctx) =>
      ctx.db
        .select()
        .from(schema.invoices)
        .where(eq(schema.invoices.id, result.invoiceId ?? '')),
    );
    expect(row).toMatchObject({ status: 'partially_paid', openCents: 20_000 });

    const error = await errorOf(
      await post(
        '/legacy-invoices',
        legacyFields('R-2025-009', {
          file: new File(['not a pdf'], 'x.pdf', { type: 'application/pdf' }),
        }),
      ),
      422,
    );
    expect(error.code).toBe('MIGRATION_FILE_UNREADABLE');
    expect(migrationFileUnreadableDetailsSchema.parse(error.details)).toEqual({
      reason: 'not_pdf',
    });
  });

  it('MIG-04: an invoice from before the first tax status cannot get a sender snapshot – COMPANY_INCOMPLETE, nothing written', async () => {
    const before = await counts();
    const error = await errorOf(
      await post('/legacy-invoices', legacyFields('R-2023-001', { invoiceDate: '2023-03-15' })),
      422,
    );
    expect(error.code).toBe('COMPANY_INCOMPLETE');
    expect(error.details).toEqual({ missing: ['tax_status'] });
    expect(await counts()).toEqual(before);
  });

  it('MIG-04: the reconciliation shows count and sums of what was taken over', async () => {
    const summary = migrationSummarySchema.parse(
      await body(await t.request('GET', '/migration/summary', { session: t.sessions.owner }), 200),
    );
    expect(summary.legacy).toEqual({ count: 2, grossCents: 169_000, openCents: 20_000 });
    expect(summary.runs.length).toBeGreaterThan(3);
    expect(summary.sequences.map((sequence) => sequence.type)).toEqual([
      'invoice',
      'correction',
      'contact',
      'product',
    ]);
  });
});

describe('start values of the number ranges', () => {
  const set = (type: string, nextValue: number, session = t.sessions.owner) =>
    t.request('POST', '/migration/number-sequences', {
      session,
      body: { type, nextValue },
    });

  it('R-NUM-05: the start value of an invoice range can be set while BillJack handed out no number', async () => {
    const state = startNumberStateSchema.parse(await body(await set('invoice', 1682), 200));
    expect(state).toMatchObject({ type: 'invoice', nextValue: 1682, settable: true });
    // Old invoices keep the old program's numbers: they do not close the range.
    expect(
      startNumberStateSchema.parse(await body(await set('invoice', 1700), 200)).nextValue,
    ).toBe(1700);
  });

  it('R-NUM-05: after the first number BillJack handed out, the start value is fixed – 409', async () => {
    const customer = await createCustomer(t);
    const issued = await finalizedInvoice(t, customer, 50_00, '2027-01-10');
    expect(issued.number).toBe('RE-1700');
    const error = await errorOf(await set('invoice', 900), 409);
    expect(error.code).toBe('MIGRATION_SEQUENCE_IN_USE');
    expect(migrationSequenceInUseDetailsSchema.parse(error.details)).toEqual({ type: 'invoice' });
    const summary = migrationSummarySchema.parse(
      await body(await t.request('GET', '/migration/summary', { session: t.sessions.owner }), 200),
    );
    expect(summary.sequences.find((sequence) => sequence.type === 'invoice')).toMatchObject({
      nextValue: 1701,
      settable: false,
    });
  });

  it('R-NUM-01: a number an old invoice carries is stepped over, not handed out twice', async () => {
    // The range stands at 1701; an invoice from the old program arrives with exactly that number.
    const taken = form(
      withoutEmpty({
        number: 'RE-1701',
        invoiceDate: '2025-04-02',
        grossCents: '25000',
        openCents: '0',
        recipientName: 'Tischlerei Holzwerk GmbH',
        file: new File([PDF], 'alt.pdf', { type: 'application/pdf' }),
      }),
    );
    await body(await post('/legacy-invoices', taken), 201);
    const customer = await createCustomer(t);
    const issued = await finalizedInvoice(t, customer, 80_00, '2027-01-11');
    expect(issued.number).toBe('RE-1702');
  });

  it('R-NUM-05: contacts and products – refused once a number exists (the import gave some), allowed before', async () => {
    // Contacts and products carry numbers from the import above.
    expect((await errorOf(await set('contact', 5000), 409)).code).toBe('MIGRATION_SEQUENCE_IN_USE');
    expect((await errorOf(await set('product', 5000), 409)).code).toBe('MIGRATION_SEQUENCE_IN_USE');
    // The correction range has not been used.
    expect(
      startNumberStateSchema.parse(await body(await set('correction', 1500), 200)),
    ).toMatchObject({ type: 'correction', nextValue: 1500, settable: true });
  });

  it('R-NUM-05: a start value below the default and below the current one can be set while no number is handed out', async () => {
    // The correction range was raised to 1500 above and has handed out no number.
    expect(
      startNumberStateSchema.parse(await body(await set('correction', 682), 200)),
    ).toMatchObject({ type: 'correction', nextValue: 682, settable: true });
    const [row] = await t.bed.inWorkspace(t.bed.workspaces.a, (ctx) =>
      ctx.db
        .select({ nextValue: schema.numberSequences.nextValue })
        .from(schema.numberSequences)
        .where(eq(schema.numberSequences.type, 'correction')),
    );
    expect(row?.nextValue).toBe(682);
  });

  it('validation: an unknown range, 0 or a text is refused', async () => {
    for (const payload of [
      { type: 'offer', nextValue: 5 },
      { type: 'invoice', nextValue: 0 },
      { type: 'invoice', nextValue: 'x' },
      { type: 'invoice', nextValue: 5, extra: true },
    ]) {
      const response = await t.request('POST', '/migration/number-sequences', {
        session: t.sessions.owner,
        body: payload,
      });
      expect(response.status, JSON.stringify(payload)).toBe(400);
    }
  });
});

describe('access', () => {
  const routes: Array<[string, string]> = [
    ['GET', '/migration/summary'],
    ['POST', '/migration/analyze'],
    ['POST', '/migration/preview'],
    ['POST', '/migration/import'],
    ['POST', '/migration/legacy-invoices'],
    ['POST', '/migration/number-sequences'],
  ];

  it('every route: 401 without a session', async () => {
    for (const [method, path] of routes) {
      expect((await t.request(method, path, {})).status, `${method} ${path}`).toBe(401);
    }
  });

  it('every route: 403 for member and reading auditor', async () => {
    for (const session of [t.sessions.member, t.sessions.readonly]) {
      for (const [method, path] of routes) {
        const response = await t.request(method, path, { session, body: {} });
        expect(response.status, `${method} ${path}`).toBe(403);
      }
    }
  });

  it('what one workspace took over is not in the other', async () => {
    const summary = migrationSummarySchema.parse(
      await body(await t.request('GET', '/migration/summary', { session: t.sessions.ownerB }), 200),
    );
    expect(summary.legacy.count).toBe(0);
    expect(summary.runs).toEqual([]);
  });

  it('validation: a missing file, an unknown kind or a broken mapping text is refused', async () => {
    expect((await post('/analyze', form({ kind: 'contacts' }))).status).toBe(400);
    expect((await post('/analyze', form({ kind: 'offers', file: file('a;b\n1;2') }))).status).toBe(
      400,
    );
    expect(
      (
        await post(
          '/preview',
          form({ kind: 'contacts', file: file('a;b\n1;2'), mapping: 'not json' }),
        )
      ).status,
    ).toBe(400);
    // Old invoices are not imported from the list: they come one by one with their PDF.
    expect(
      (
        await post(
          '/import',
          form({
            kind: 'legacy_invoices',
            file: file('a;b\n1;2'),
            mapping: JSON.stringify(contactMapping({})),
          }),
        )
      ).status,
    ).toBe(400);
  });
});

describe('old invoices and corrections', () => {
  it('MIG-04: an old invoice can be cancelled like any other (it has no items)', async () => {
    const [row] = await t.inA((ctx) =>
      ctx.db.select().from(schema.invoices).where(eq(schema.invoices.number, 'R-2025-002')),
    );
    // R-KOR-01: this one was taken over without a customer number, so it has no contact. The
    // cancellation names the contact it is addressed to; without one it is blocked.
    const cancel = (contactId?: string) =>
      t.request('POST', '/corrections/cancel', {
        session: t.sessions.owner,
        body: { invoiceId: row?.id, reason: 'Probe', ...(contactId ? { contactId } : {}) },
      });
    expect(row?.contactId).toBeNull();
    const blocked = await cancel();
    expect(blocked.status).toBe(422);
    expect(await blocked.json()).toMatchObject({
      error: { details: { findings: [{ code: 'recipient_address_missing' }] } },
    });
    const created = await t.request('POST', '/contacts', {
      session: t.sessions.owner,
      body: {
        kind: 'person',
        roles: ['customer'],
        salutation: null,
        title: null,
        firstName: 'Anna',
        lastName: 'Beispiel',
        nameAddition: null,
        organizationName: null,
        parentOrganizationId: null,
        position: null,
        formOfAddress: 'formal',
        paymentTermDays: null,
        isBusiness: false,
        vatId: null,
        notes: null,
        customFields: {},
        channels: [],
        bankAccounts: [],
        addresses: [
          {
            label: null,
            street: 'Hafenstraße 3',
            addressAddition: null,
            zip: '24103',
            city: 'Kiel',
            country: 'DE',
            isBilling: true,
          },
        ],
      },
    });
    expect(created.status).toBe(201);
    const response = await cancel(((await created.json()) as { id: string }).id);
    // R-KOR-01/05: the cancellation is a counter-document over the whole gross amount; the
    // invoice itself stays as it is. (It has no items – the correction's PDF lists none; see protocol.)
    expect(response.status).toBe(201);
    const correction = (await response.json()) as {
      kind: string;
      grossCents: number;
      number: string;
    };
    expect(correction).toMatchObject({ kind: 'correction', grossCents: -50_000 });
    const [after] = await t.inA((ctx) =>
      ctx.db.select().from(schema.invoices).where(eq(schema.invoices.number, 'R-2025-002')),
    );
    expect(after).toMatchObject({ legacy: true, grossCents: 50_000 });
  });
});
