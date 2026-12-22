// The list, the sums, the CSV export and what other modules may use from receipts (`public.ts`).
import {
  receiptListResponseSchema,
  receiptSummaryResponseSchema,
  type Receipt,
  type ReceiptListItem,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../../kernel/index.ts';
import * as receipts from './public.ts';
import {
  CATEGORY_KEYS,
  categoryId,
  createContact,
  createTransaction,
  errorOf,
  eventsOf,
  finalize,
  finalized,
  item,
  newDraft,
  readReceipt,
  readyDraft,
  save,
  startReceiptsBed,
  type ReceiptsBed,
} from './testing.ts';

let t: ReceiptsBed;
let office: string;
let software: string;
let income: string;
let nordhandel: string;
/** Open, due 2027-02-01 (overdue on 2027-03-05), 23,80 €, office. */
let overdue: Receipt;
/** Open, due 2027-04-01, 120,00 € software, contact `nordhandel`, tags and notes. */
let open: Receipt;
/** Income, 500,00 €. */
let sale: Receipt;
/** Two items, 35,00 €. */
let split: Receipt;
/** Paid by the tests of `public.ts`. */
let toPay: Receipt;
let cancelled: Receipt;
let draft: Receipt;

const owner = () => t.sessions.owner;
const inA = <T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> =>
  t.bed.inWorkspace(t.bed.workspaces.a, fn);

const list = async (query: string, session = t.sessions.readonly) => {
  const response = await t.call('GET', `?${query}`, { session });
  expect(response.status, query).toBe(200);
  const page = receiptListResponseSchema.parse(await response.json());
  return { items: page.items, next: page.nextCursor ?? null };
};

const ids = (items: readonly ReceiptListItem[]) => items.map((entry) => entry.id);

beforeAll(async () => {
  t = await startReceiptsBed();
  const a = t.bed.workspaces.a;
  office = await categoryId(t, a, CATEGORY_KEYS.office);
  software = await categoryId(t, a, CATEGORY_KEYS.software);
  income = await categoryId(t, a, CATEGORY_KEYS.income);
  nordhandel = await createContact(t, a, 'Nordhandel Jensen');

  overdue = await finalized(t, {
    changes: {
      number: 'R-OLD',
      counterpartyName: 'Altlast GmbH',
      receiptDate: '2027-01-15',
      dueDate: '2027-02-01',
      items: [item(office, 2380)],
    },
  });
  open = await finalized(t, {
    changes: {
      number: '=HYPERLINK("http://evil.example","x")',
      counterpartyName: '@SUM(1)',
      contactId: nordhandel,
      receiptDate: '2027-02-20',
      dueDate: '2027-04-01',
      notes: '<script>alert(1)</script>',
      tags: ['hosting'],
      items: [item(software, 12_000, { description: 'Serverhosting' })],
    },
  });
  sale = await finalized(t, {
    changes: {
      direction: 'income',
      number: 'E-1',
      counterpartyName: 'Käufer Meier',
      receiptDate: '2027-03-01',
      items: [item(income, 50_000)],
    },
  });
  split = await finalized(t, {
    changes: {
      number: 'S-1',
      counterpartyName: 'Papierhaus Nord GmbH',
      receiptDate: '2027-03-03',
      items: [item(office, 2380), item(software, 1120)],
    },
  });
  toPay = await finalized(t, {
    changes: {
      number: 'P-1',
      counterpartyName: 'Bezahlt AG',
      receiptDate: '2027-03-02',
      items: [item(office, 1000)],
    },
  });
  cancelled = await finalized(t, {
    changes: {
      number: 'C-1',
      counterpartyName: 'Storno KG',
      receiptDate: '2027-03-04',
      items: [item(office, 700)],
    },
  });
  await t.call('POST', `/${cancelled.id}/cancel`, { session: owner(), body: { reason: 'Test' } });
  draft = await readyDraft(t, { changes: { number: 'D-1', counterpartyName: 'Entwurf & Co' } });
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('GET /receipts', () => {
  it('RCP-02: lists the receipts with the fields of the schema; one item shows its category, several none', async () => {
    const { items } = await list('limit=200');
    expect(items).toHaveLength(7);
    const byId = new Map(items.map((entry) => [entry.id, entry]));
    expect(byId.get(overdue.id)).toMatchObject({
      status: 'open',
      isOverdue: true,
      direction: 'expense',
      number: 'R-OLD',
      counterpartyName: 'Altlast GmbH',
      grossCents: 2380,
      openCents: 2380,
      categoryName: 'Bürobedarf, Porto, Fachliteratur',
      itemCount: 1,
      hasFile: true,
    });
    expect(byId.get(split.id)).toMatchObject({ categoryName: null, itemCount: 2 });
    expect(byId.get(cancelled.id)).toMatchObject({
      status: 'cancelled',
      openCents: 0,
      isOverdue: false,
    });
    expect(byId.get(draft.id)).toMatchObject({ status: 'draft', finalizedAt: null, openCents: 0 });
    expect(byId.get(open.id)?.isOverdue).toBe(false);
  });

  it('the tabs show their status; overdue is derived from the due date', async () => {
    expect(ids((await list('tab=draft')).items)).toEqual([draft.id]);
    expect(ids((await list('tab=overdue')).items)).toEqual([overdue.id]);
    expect(ids((await list('tab=cancelled')).items)).toEqual([cancelled.id]);
    expect((await list('tab=open')).items).toHaveLength(5);
    expect((await list('tab=paid')).items).toEqual([]);
    expect((await list('tab=partially_paid')).items).toEqual([]);
  });

  it('filters: direction, words in number / other side / notes / tags / descriptions, contact, category, dates', async () => {
    expect(ids((await list('direction=income')).items)).toEqual([sale.id]);
    expect(ids((await list('q=altlast')).items)).toEqual([overdue.id]);
    expect(ids((await list('q=serverhosting')).items)).toEqual([open.id]);
    expect(ids((await list('q=hosting')).items)).toEqual([open.id]);
    expect(ids((await list('q=%3Cscript%3E')).items)).toEqual([open.id]);
    expect(ids((await list('q=p-1')).items)).toEqual([toPay.id]);
    expect((await list('q=nothing-like-this')).items).toEqual([]);
    // the words are searched for literally – a LIKE wildcard matches nothing
    expect((await list('q=%25')).items).toEqual([]);
    expect(ids((await list(`contactId=${nordhandel}`)).items)).toEqual([open.id]);
    expect(ids((await list(`categoryId=${income}`)).items)).toEqual([sale.id]);
    expect(new Set(ids((await list(`categoryId=${software}`)).items))).toEqual(
      new Set([open.id, split.id]),
    );
    expect(new Set(ids((await list('from=2027-03-01&to=2027-03-02')).items))).toEqual(
      new Set([sale.id, toPay.id]),
    );
  });

  it('pages in every sort order: no row twice, none missing, second key id', async () => {
    const all = (await list('limit=200')).items;
    for (const sort of ['date', '-date', 'added', '-added', 'due', '-due', 'gross', '-gross']) {
      const seen: string[] = [];
      let cursor: string | null = null;
      for (let page = 0; page < 10; page += 1) {
        const result: Awaited<ReturnType<typeof list>> = await list(
          `sort=${sort}&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
        );
        seen.push(...ids(result.items));
        cursor = result.next;
        if (!cursor) break;
      }
      expect(seen, sort).toHaveLength(all.length);
      expect(new Set(seen).size, sort).toBe(all.length);
    }
    const byGross = (await list('sort=-gross&limit=200')).items.map((entry) => entry.grossCents);
    expect(byGross).toEqual([...byGross].sort((x, y) => y - x));
    const byDate = (await list('sort=date&limit=200')).items.filter((entry) => entry.receiptDate);
    expect(byDate.map((entry) => entry.receiptDate)).toEqual(
      byDate.map((entry) => entry.receiptDate).sort(),
    );
  });

  it('refuses a cursor that is no cursor or belongs to another sort order or tab', async () => {
    const first = await list('sort=-gross&limit=2');
    expect(first.next).not.toBeNull();
    for (const query of [
      'cursor=garbage',
      `sort=gross&cursor=${first.next ?? ''}`,
      `sort=-gross&tab=open&cursor=${first.next ?? ''}`,
    ]) {
      const response = await t.call('GET', `?${query}`, { session: t.sessions.readonly });
      expect(response.status, query).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    }
    for (const query of [
      'limit=0',
      'limit=201',
      'tab=nope',
      'sort=nope',
      'from=2027-3-1',
      'direction=up',
    ]) {
      expect(
        (await t.call('GET', `?${query}`, { session: t.sessions.readonly })).status,
        query,
      ).toBe(400);
    }
  });
});

describe('GET /receipts/summary', () => {
  it('counts per tab and sums the open amounts of finalized, not cancelled receipts per direction', async () => {
    const response = await t.call('GET', '/summary', { session: t.sessions.readonly });
    expect(response.status).toBe(200);
    const summary = receiptSummaryResponseSchema.parse(await response.json());
    expect(summary).toEqual({
      counts: { all: 7, draft: 1, open: 5, overdue: 1, partially_paid: 0, paid: 0, cancelled: 1 },
      // 23,80 + 120,00 + 35,00 + 10,00 (cancelled 7,00 does not count)
      openExpenseCents: 2380 + 12_000 + 3500 + 1000,
      openIncomeCents: 50_000,
    });
  });

  it('follows the same filter as the list', async () => {
    const response = await t.call('GET', '/summary?direction=income', {
      session: t.sessions.readonly,
    });
    const summary = receiptSummaryResponseSchema.parse(await response.json());
    expect(summary.counts).toMatchObject({ all: 1, open: 1, draft: 0 });
    expect(summary).toMatchObject({ openExpenseCents: 0, openIncomeCents: 50_000 });
  });
});

describe('GET /receipts/export', () => {
  it('RCP-10/R-BEL-03: finalized receipts only, as CSV; formulas defused, markup stays text, amounts are numbers', async () => {
    const response = await t.call('GET', '/export', { session: t.sessions.readonly });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toMatch(
      /^attachment; filename="belege\.csv"/,
    );
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const bytes = new Uint8Array(await response.arrayBuffer());
    // UTF-8 with a byte order mark, so a spreadsheet reads the umlauts right
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(text.startsWith('\uFEFFNummer;Belegdatum;')).toBe(true);
    const lines = text.trimEnd().split('\r\n');
    // header + the six finalized receipts (the draft is not exported, the cancelled one is)
    expect(lines).toHaveLength(7);
    expect(text).not.toContain('D-1');
    // the formula cells are defused with a leading quote
    expect(text).toContain(`'=HYPERLINK(""http://evil.example"",""x"")`);
    expect(text).toContain(";'@SUM(1);");
    // markup is text – not changed, only quoted if it needs to be
    expect(text).toContain('<script>alert(1)</script>');
    // amounts are plain numbers, never defused
    const row = lines.find((line) => line.includes('R-OLD'));
    expect(row).toBe(
      'R-OLD;15.01.2027;01.02.2027;Ausgabe;Altlast GmbH;Bürobedarf, Porto, Fachliteratur;Bank;Offen;ja;23,80;23,80;0,00;;',
    );
    const income = lines.find((line) => line.startsWith('E-1;'));
    expect(income).toContain(';Einnahme;Käufer Meier;');
    expect(income).toContain(';500,00;500,00;');
  });

  it('exports the filter of the list, and refuses a tab that does not exist', async () => {
    const text = await (await t.call('GET', '/export?tab=cancelled', { session: owner() })).text();
    expect(text.trimEnd().split('\r\n')).toHaveLength(2);
    expect(text).toContain('Storniert');
    const response = await t.call('GET', '/export?tab=draft', { session: owner() });
    expect((await response.text()).trimEnd().split('\r\n')).toHaveLength(1);
    expect((await t.call('GET', '/export?tab=nope', { session: owner() })).status).toBe(400);
  });
});

describe('public.ts', () => {
  it('getReceipt: the receipt, drafts and cancelled ones too; null for an unknown one and for one of another workspace', async () => {
    expect((await inA((ctx) => receipts.getReceipt(ctx, open.id)))?.status).toBe('open');
    expect((await inA((ctx) => receipts.getReceipt(ctx, draft.id)))?.status).toBe('draft');
    expect((await inA((ctx) => receipts.getReceipt(ctx, cancelled.id)))?.status).toBe('cancelled');
    expect(
      await inA((ctx) => receipts.getReceipt(ctx, '0190a000-0000-7000-8000-000000000001')),
    ).toBeNull();
    const foreign = await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
      receipts.getReceipt(ctx, open.id),
    );
    expect(foreign).toBeNull();
  });

  it('countDraftsDated: drafts dated in the period (the year-end check of 4.2)', async () => {
    const day = draft.receiptDate;
    if (day === null) throw new Error('the draft has a date');
    expect(
      await inA((ctx) => receipts.countDraftsDated(ctx, { from: day, to: day })),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await inA((ctx) => receipts.countDraftsDated(ctx, { from: '2031-01-01', to: '2031-12-31' })),
    ).toBe(0);
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
        receipts.countDraftsDated(ctx, { from: day, to: day }),
      ),
    ).toBe(0);
    expect(await inA((ctx) => receipts.listReverseChargeOfYear(ctx, 2031))).toEqual([]);
  });

  it('listOpenReceipts: finalized receipts with an open amount, earliest due first, by direction and contact', async () => {
    const all = await inA((ctx) => receipts.listOpenReceipts(ctx));
    expect(all.map((entry) => entry.id).slice(0, 2)).toEqual([overdue.id, open.id]);
    expect(all.map((entry) => entry.id)).not.toContain(draft.id);
    expect(all.map((entry) => entry.id)).not.toContain(cancelled.id);
    expect(
      (await inA((ctx) => receipts.listOpenReceipts(ctx, { direction: 'income' }))).map(
        (entry) => entry.id,
      ),
    ).toEqual([sale.id]);
    expect(
      (await inA((ctx) => receipts.listOpenReceipts(ctx, { contactId: nordhandel }))).map(
        (entry) => entry.id,
      ),
    ).toEqual([open.id]);
  });

  it('applyPayment/revertPayment: part → partially_paid, rest → paid (+ receipt.paid), back → open', async () => {
    const id = toPay.id;
    const part = await inA((ctx) => receipts.applyPayment(ctx, id, 400));
    expect(part).toMatchObject({ status: 'partially_paid', openCents: 600 });
    expect(await eventsOf(t, id, 'receipt.paid')).toHaveLength(0);

    const rest = await inA((ctx) => receipts.applyPayment(ctx, id, 600));
    expect(rest).toMatchObject({ status: 'paid', openCents: 0 });
    expect(await eventsOf(t, id, 'receipt.paid')).toHaveLength(1);
    expect((await eventsOf(t, id, 'receipt.paid'))[0]?.payload).toEqual({
      receiptId: id,
      direction: 'expense',
      grossCents: 1000,
    });

    const back = await inA((ctx) => receipts.revertPayment(ctx, id, 600));
    expect(back).toMatchObject({ status: 'partially_paid', openCents: 600 });
    const open = await inA((ctx) => receipts.revertPayment(ctx, id, 400));
    expect(open).toMatchObject({ status: 'open', openCents: 1000 });

    const changes = await eventsOf(t, id, 'receipt.open_amount_changed');
    expect(changes.map((event) => event.payload)).toEqual([
      { receiptId: id, openCents: 600, status: 'partially_paid' },
      { receiptId: id, openCents: 0, status: 'paid' },
      { receiptId: id, openCents: 600, status: 'partially_paid' },
      { receiptId: id, openCents: 1000, status: 'open' },
    ]);
    // the content of the receipt never changed
    const current = await inA((ctx) => receipts.getReceipt(ctx, id));
    expect(current?.items).toEqual(toPay.items);
  });

  it('a payment above the open amount, or a payback above the total → RECEIPT_OPEN_AMOUNT_EXCEEDED, nothing changed', async () => {
    const id = split.id;
    const before = await eventsOf(t, id);
    await expect(inA((ctx) => receipts.applyPayment(ctx, id, 3501))).rejects.toMatchObject({
      status: 409,
      code: 'RECEIPT_OPEN_AMOUNT_EXCEEDED',
    });
    await expect(inA((ctx) => receipts.revertPayment(ctx, id, 1))).rejects.toMatchObject({
      code: 'RECEIPT_OPEN_AMOUNT_EXCEEDED',
    });
    const current = await inA((ctx) => receipts.getReceipt(ctx, id));
    expect(current).toMatchObject({ status: 'open', openCents: 3500 });
    expect(await eventsOf(t, id)).toHaveLength(before.length);
  });

  it('refuses a draft, a cancelled receipt and an amount that is no positive integer', async () => {
    await expect(inA((ctx) => receipts.applyPayment(ctx, draft.id, 100))).rejects.toMatchObject({
      status: 409,
      code: 'RECEIPT_NOT_FINALIZED',
    });
    await expect(inA((ctx) => receipts.applyPayment(ctx, cancelled.id, 100))).rejects.toMatchObject(
      {
        status: 409,
        code: 'RECEIPT_ALREADY_CANCELLED',
      },
    );
    for (const cents of [0, -5, 1.5, Number.NaN]) {
      await expect(inA((ctx) => receipts.applyPayment(ctx, open.id, cents))).rejects.toMatchObject({
        status: 400,
        code: 'VALIDATION_FAILED',
      });
      await expect(inA((ctx) => receipts.revertPayment(ctx, open.id, cents))).rejects.toMatchObject(
        {
          status: 400,
        },
      );
    }
  });

  it('a payment on a receipt of another workspace is NOT_FOUND', async () => {
    await expect(
      t.bed.inWorkspace(t.bed.workspaces.b, (ctx) => receipts.applyPayment(ctx, open.id, 100)),
    ).rejects.toMatchObject({ status: 404 });
    const current = await inA((ctx) => receipts.getReceipt(ctx, open.id));
    expect(current?.openCents).toBe(12_000);
  });

  it('createDraftFromTransaction: the same draft as the route; refuses an allocated line', async () => {
    const line = await createTransaction(t, t.bed.workspaces.a, { amountCents: 777 });
    const made = await inA((ctx) => receipts.createDraftFromTransaction(ctx, line.id));
    expect(made).toMatchObject({
      status: 'draft',
      source: 'transaction',
      sourceTransactionId: line.id,
    });
    expect(made.items[0]?.amountCents).toBe(777);
    expect(await eventsOf(t, made.id, 'receipt.draft_created')).toHaveLength(1);
    await inA((ctx) =>
      ctx.db
        .update(schema.transactions)
        .set({ state: 'allocated', openCents: 0 })
        .where(eq(schema.transactions.id, line.id)),
    );
    await expect(
      inA((ctx) => receipts.createDraftFromTransaction(ctx, line.id)),
    ).rejects.toMatchObject({
      code: 'RECEIPT_TRANSACTION_NOT_OPEN',
    });
  });

  it('a draft from a line finalizes into a receipt that names the line in its event (RCP-09)', async () => {
    const line = await createTransaction(t, t.bed.workspaces.a, { amountCents: 4990 });
    const made = await newDraft(t, owner(), { source: 'transaction', transactionId: line.id });
    const ready = await save(t, made, {
      items: [item(office, 4990)],
      number: 'T-1',
    });
    // the file is still missing: an own receipt text stands in for it here
    const withText = await save(t, ready, {
      selfMade: { occasion: 'Hosting März', reason: 'Beleg kommt später' },
    });
    const receipt = await readReceipt(await finalize(t, withText));
    expect(receipt.sourceTransactionId).toBe(line.id);
    expect((await eventsOf(t, receipt.id, 'receipt.finalized'))[0]?.payload).toMatchObject({
      sourceTransactionId: line.id,
      grossCents: 4990,
    });
  });
});
