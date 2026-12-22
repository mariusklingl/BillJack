// `/api/v1/search` against a real PostgreSQL (PLT-04): the index follows the
// events of the other modules, "677" finds the invoice and its payment, a typo finds the contact,
// one workspace never sees another's records (not even by similar spelling), the input is text,
// and a rebuild gives the same index as the events. Invented data only.
import {
  bankingEvents,
  searchRebuildResponseSchema,
  searchResponseSchema,
  type SearchHit,
} from '@billjack/contracts';
import { numbering, type Ctx } from '../../kernel/index.ts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as banking from '../banking/public.ts';
import * as catalog from '../catalog/public.ts';
import * as contacts from '../contacts/public.ts';
import * as invoices from '../invoices/public.ts';
import * as receipts from '../receipts/public.ts';
import {
  createCustomer,
  createLine,
  createProduct,
  errorOf,
  finalizedInvoice,
  finalizedReceipt,
  readJson,
  setUpCompany,
  indexRows,
  setContactArchived,
  startSearchBed,
  type SearchBed,
} from './testing.ts';

let t: SearchBed;
let sonnenhof: string;
let zeitgeist: string;
let invoiceId: string;
let invoiceNumber: string;
let lineId: string;
let receiptId: string;
let productId: string;

const A = () => t.bed.workspaces.a;
const B = () => t.bed.workspaces.b;

beforeAll(async () => {
  t = await startSearchBed();
  await setUpCompany(t, A());
  await setUpCompany(t, B());
  await t.bed.inWorkspace(A(), (ctx) =>
    numbering.change(ctx, 'invoice', { format: 'RE-%NUMBER', nextValue: 2677 }),
  );
  sonnenhof = await createCustomer(t, A(), 'Sonnenhof GmbH');
  zeitgeist = await createCustomer(t, B(), 'Zeitgeist Verlag');
  const invoice = await finalizedInvoice(t, sonnenhof, 25500);
  invoiceId = invoice.id;
  invoiceNumber = invoice.number ?? '';
  const line = await createLine(t, {
    amountCents: 25500,
    counterpartyName: 'Sonnenhof GmbH',
    reference: `Rechnung ${invoiceNumber}`,
    counterpartyIban: 'DE44990123453000000005',
  });
  lineId = line.id;
  const receipt = await finalizedReceipt(t, {
    number: 'ER-4711',
    counterpartyName: 'Papierhaus Nord GmbH',
    grossCents: 4990,
  });
  receiptId = receipt.id;
  productId = await createProduct(t, A(), 'Website-Pflege', 'P-100');
  // The same names in the other workspace, so the isolation tests have something to find.
  await createProduct(t, B(), 'Website-Pflege Zeitgeist', 'P-100');
  await t.deliver();
}, 240_000);

afterAll(async () => {
  await t?.bed.close();
});

async function search(q: string, session = t.sessions.owner): Promise<SearchHit[]> {
  const response = await t.call('GET', `/search?q=${encodeURIComponent(q)}`, { session });
  return searchResponseSchema.parse(await readJson(response, 200)).items;
}

const ids = (hits: SearchHit[]) => hits.map((hit) => hit.entityId);

describe('finding records (PLT-04)', () => {
  it('"677" finds the invoice and the payment', async () => {
    expect(invoiceNumber).toBe('RE-2677');
    const hits = await search('677');
    expect(ids(hits)).toContain(invoiceId);
    expect(ids(hits)).toContain(lineId);
    expect(hits.find((hit) => hit.entityId === invoiceId)).toMatchObject({
      entityType: 'invoice',
      title: 'RE-2677',
      amountCents: 25500,
      status: 'open',
      date: '2027-03-01',
    });
    expect(hits.find((hit) => hit.entityId === lineId)).toMatchObject({
      entityType: 'transaction',
      title: 'Sonnenhof GmbH',
      subtitle: 'Rechnung RE-2677',
      amountCents: 25500,
      status: 'open',
    });
  });

  it('a typo in the name still finds the contact', async () => {
    const hits = await search('Sonenhof');
    expect(hits[0]).toMatchObject({ entityType: 'contact', entityId: sonnenhof });
  });

  it('finds by part of a name, by number and by amount; kinds come in a fixed order', async () => {
    expect(ids(await search('papierhaus'))).toEqual([receiptId]);
    expect(ids(await search('ER-4711'))).toEqual([receiptId]);
    expect(ids(await search('255,00'))).toEqual(expect.arrayContaining([invoiceId, lineId]));
    const care = await search('website pflege');
    expect(care.filter((hit) => hit.entityType === 'product').map((hit) => hit.entityId)).toEqual([
      productId,
    ]);
    expect(care.map((hit) => hit.entityType)).toContain('invoice');
    const kinds = (await search('sonnenhof')).map((hit) => hit.entityType);
    expect(kinds).toEqual([...kinds].sort((a, b) => order(a) - order(b)));
    expect(kinds).toEqual(expect.arrayContaining(['contact', 'transaction']));
  });

  it('every word has to occur', async () => {
    expect(ids(await search('sonnenhof 677'))).toEqual(expect.arrayContaining([lineId]));
    expect(await search('sonnenhof ER-4711')).toEqual([]);
  });

  it('a query that matches nothing gives an empty list', async () => {
    expect(await search('Quartalsbericht')).toEqual([]);
  });

  it('holds only what the list shows: no IBAN, no note', async () => {
    expect(await search('DE44990123453000000005')).toEqual([]);
    const rows = await indexRows(t, A());
    expect(JSON.stringify(rows)).not.toMatch(/de44|99012345/i);
  });

  it('shows at most 20 hits per kind', async () => {
    for (let n = 1; n <= 25; n += 1) await createProduct(t, A(), `Lizenz Modul ${String(n)}`);
    await t.deliver();
    const hits = await search('Lizenz');
    expect(hits).toHaveLength(20);
    expect(new Set(hits.map((hit) => hit.entityType))).toEqual(new Set(['product']));
  });
});

const order = (type: string): number =>
  ['contact', 'product', 'invoice', 'correction', 'receipt', 'transaction'].indexOf(type);

describe('the index follows the events', () => {
  it('a payment changes the status of the invoice hit', async () => {
    await t.inA(async (ctx) => {
      await invoices.applyPayment(ctx, invoiceId, 25500);
      await banking.setAllocationState(ctx, lineId, 0);
    });
    await t.deliver();
    const hits = await search('RE-2677');
    expect(hits.find((hit) => hit.entityId === invoiceId)?.status).toBe('paid');
    expect(hits.find((hit) => hit.entityId === lineId)?.status).toBe('allocated');
  });

  it('an archived contact leaves the search and comes back when it is restored', async () => {
    await setContactArchived(t, A(), sonnenhof, true);
    await t.deliver();
    expect(ids(await search('Sonnenhof'))).not.toContain(sonnenhof);
    await setContactArchived(t, A(), sonnenhof, false);
    await t.deliver();
    expect(ids(await search('Sonnenhof'))).toContain(sonnenhof);
  });

  it('delivering the same events again changes nothing', async () => {
    const before = await indexRows(t, A());
    expect(await t.deliver()).toBe(0);
    expect(await indexRows(t, A())).toEqual(before);
  });
});

describe('a workspace never finds another one (PLT-04)', () => {
  it('A finds nothing of B – not by name, not by similar spelling', async () => {
    for (const q of ['Zeitgeist', 'Zeitgeits Verlag', 'zeitgeist verlag', 'Verlag']) {
      expect(await search(q, t.sessions.owner)).toEqual([]);
    }
    const care = await search('Website-Pflege');
    expect(care.filter((hit) => hit.entityType === 'product').map((hit) => hit.entityId)).toEqual([
      productId,
    ]);
    expect(care.map((hit) => hit.title)).not.toContain('Website-Pflege Zeitgeist');
  });

  it('B finds its own records – and none of A', async () => {
    const hits = await search('Zeitgeist', t.sessions.ownerB);
    expect(ids(hits)).toContain(zeitgeist);
    expect(await search('Sonnenhof', t.sessions.ownerB)).toEqual([]);
    expect(await search('RE-2677', t.sessions.ownerB)).toEqual([]);
    expect(await search('Papierhaus', t.sessions.ownerB)).toEqual([]);
  });

  it('the rows of the index belong to their workspace', async () => {
    const rows = await t.inA((ctx) =>
      ctx.db
        .select({ workspaceId: schema.searchDocuments.workspaceId })
        .from(schema.searchDocuments),
    );
    expect(rows.every((row) => row.workspaceId === A().id)).toBe(true);
  });
});

describe('the input is text', () => {
  it('special characters and SQL fragments find nothing and break nothing', async () => {
    const inputs = [
      '%%',
      '____',
      's%f',
      '\\\\',
      "'; drop table search_documents; --",
      "x' or '1'='1",
      '") or true --',
      '&|!():*<>',
      '"unclosed quote',
      '-- ',
    ];
    for (const q of inputs) expect(await search(q), q).toEqual([]);
    expect(await search('sonnenhof')).not.toEqual([]);
    const rows = await t.inA((ctx) => ctx.db.select().from(schema.searchDocuments));
    expect(rows.length).toBeGreaterThan(5);
  });

  it('a percent sign or an underscore is not a wildcard', async () => {
    expect(await search('2%677')).toEqual([]);
    expect(await search('26_7')).toEqual([]);
    expect(await search('26_77')).toEqual([]);
    expect(ids(await search('RE-2677'))).toContain(invoiceId);
  });

  it('websearch syntax is read as words, not as an instruction', async () => {
    expect(ids(await search('"sonnenhof" -zeitgeist'))).toContain(sonnenhof);
  });
});

describe('access and validation', () => {
  it('needs a session', async () => {
    const response = await t.call('GET', '/search?q=sonnenhof');
    expect(response.status).toBe(401);
  });

  it('read access is enough', async () => {
    expect(ids(await search('sonnenhof', t.sessions.readonly))).toContain(sonnenhof);
  });

  it('refuses a missing, a too short and a too long query', async () => {
    for (const path of [
      '/search',
      '/search?q=',
      '/search?q=a',
      '/search?q=ab%00cd',
      '/search?q=ab%0Acd',
      `/search?q=${'x'.repeat(101)}`,
    ]) {
      const response = await t.call('GET', path, { session: t.sessions.owner });
      expect(response.status, path).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
    expect(
      (await t.call('GET', `/search?q=${'x'.repeat(100)}`, { session: t.sessions.owner })).status,
    ).toBe(200);
  });

  it('answers a write attempt on the read route with 404 or 405, never with data', async () => {
    const response = await t.call('POST', '/search?q=sonnenhof', {
      session: t.sessions.owner,
      body: {},
    });
    expect([404, 405]).toContain(response.status);
  });
});

describe('the rebuild', () => {
  it('gives the same index as the events (and an unknown id of nobody)', async () => {
    const fromEvents = await indexRows(t, A());
    const answer = searchRebuildResponseSchema.parse(
      await readJson(await t.call('POST', '/search/rebuild', { session: t.sessions.owner }), 200),
    );
    expect(answer.documents).toBe(fromEvents.length);
    expect(await indexRows(t, A())).toEqual(fromEvents);
    // B was not touched.
    expect((await indexRows(t, B())).length).toBeGreaterThan(0);
  });

  it('heals a record whose event was lost', async () => {
    await t.inA((ctx) =>
      ctx.db.delete(schema.searchDocuments).where(eq(schema.searchDocuments.entityId, invoiceId)),
    );
    expect(ids(await search('RE-2677'))).not.toContain(invoiceId);
    await t.call('POST', '/search/rebuild', { session: t.sessions.owner });
    expect(ids(await search('RE-2677'))).toContain(invoiceId);
  });

  it('is recorded in the audit log and needs the right to manage', async () => {
    const forbidden = await t.call('POST', '/search/rebuild', { session: t.sessions.member });
    expect(forbidden.status).toBe(403);
    expect((await t.call('POST', '/search/rebuild', { session: t.sessions.readonly })).status).toBe(
      403,
    );
    expect((await t.call('POST', '/search/rebuild')).status).toBe(401);
    const events = await t.inA((ctx) =>
      ctx.db
        .select({ type: schema.outboxEvents.type })
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.type, 'search.index_rebuilt')),
    );
    expect(events.length).toBeGreaterThanOrEqual(2);
  });

  it('indexes the lines of an import in one step', async () => {
    const importId = uuidv7();
    const fileId = uuidv7();
    const lineIds = [uuidv7(), uuidv7()];
    await t.inA(async (ctx) => {
      const [account] = await ctx.db
        .select({ id: schema.paymentAccounts.id })
        .from(schema.paymentAccounts)
        .limit(1);
      if (!account) throw new Error('no account');
      await ctx.db.insert(schema.files).values({
        id: fileId,
        workspaceId: ctx.workspaceId,
        sha256: 'b'.repeat(64),
        sizeBytes: 100,
        mime: 'text/csv',
        storageKey: `test/${fileId}`,
        originalName: 'umsaetze.csv',
      });
      await ctx.db.insert(schema.bankImports).values({
        id: importId,
        workspaceId: ctx.workspaceId,
        accountId: account.id,
        fileId,
        profile: 'n26_csv',
        rowsTotal: 2,
        rowsNew: 2,
        rowsDuplicate: 0,
        rowsInvalid: 0,
        balanceBeforeCents: 0,
        balanceAfterCents: 0,
        retainUntil: '2035-12-31',
      });
      for (const [index, id] of lineIds.entries()) {
        await ctx.db.insert(schema.transactions).values({
          id,
          workspaceId: ctx.workspaceId,
          accountId: account.id,
          importId,
          bookingDate: '2027-03-05',
          counterpartyName: 'Hafenkontor Kiel',
          type: 'transfer',
          fingerprint: String(index + 1).repeat(64),
          fingerprintSeq: 1,
          raw: { Verwendungszweck: 'x' },
          reference: `Miete März ${String(index + 1)}`,
          amountCents: -(100000 + index),
          openCents: 100000 + index,
          state: 'open',
          searchText: '',
        });
      }
    });
    await t.inA((ctx) =>
      ctx.emit(
        bankingEvents.BankImported,
        {
          importId,
          accountId: uuidv7(),
          rowsNew: 2,
          rowsDuplicate: 0,
          rowsInvalid: 0,
          from: '2027-03-05',
          to: '2027-03-05',
        },
        { entity: { type: 'bank_import', id: importId }, summary: 'Import' },
      ),
    );
    await t.deliver();
    const hits = await search('Hafenkontor');
    expect(ids(hits).sort()).toEqual([...lineIds].sort());
    expect(hits[0]).toMatchObject({ entityType: 'transaction', status: 'open' });
  });
});

describe('the readers the rebuild uses (public.ts of the modules)', () => {
  async function pages(
    next: (ctx: Ctx, after: string | null, limit: number) => Promise<string[]>,
    workspace = A(),
  ): Promise<string[]> {
    return t.inA(async (ctx) => {
      const all: string[] = [];
      let after: string | null = null;
      for (;;) {
        const page = await next(ctx, after, 2);
        all.push(...page);
        const last = page.at(-1);
        if (page.length < 2 || last === undefined) return all;
        after = last;
      }
    }, workspace);
  }

  it('hand out every id once, in order, a page at a time – of their own workspace only', async () => {
    const contactIds = await pages(contacts.listContactIds);
    expect(contactIds).toEqual([sonnenhof]);
    const productIds = await pages(catalog.listProductIds);
    expect(productIds).toHaveLength(26);
    expect(new Set(productIds).size).toBe(26);
    expect(productIds).toEqual([...productIds].sort());
    expect(await pages(invoices.listFinalizedInvoiceIds)).toEqual([invoiceId]);
    expect(await pages(receipts.listFinalizedReceiptIds)).toEqual([receiptId]);
    expect(await pages(contacts.listContactIds, B())).toEqual([zeitgeist]);
    expect(await pages(contacts.listContactIds, A())).not.toContain(zeitgeist);
  });

  it('hand out the movements of a workspace in pages', async () => {
    const all = await t.inA(async (ctx) => {
      const ids: string[] = [];
      let after: string | null = null;
      for (;;) {
        const page = await banking.listTransactionsForIndex(ctx, { after, limit: 1 });
        ids.push(...page.map((line) => line.id));
        const last = page.at(-1);
        if (page.length < 1 || last === undefined) return ids;
        after = last.id;
      }
    });
    expect(all).toContain(lineId);
    expect(new Set(all).size).toBe(all.length);
  });
});
