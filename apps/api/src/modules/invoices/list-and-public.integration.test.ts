// The list, the sums, the CSV export (INV-01/02) and what other modules may use from invoices
// (`public.ts`: payments, sending, drafts from other modules, the stored PDF).
import { createHash } from 'node:crypto';
import {
  invoiceListResponseSchema,
  invoiceSummaryResponseSchema,
  type Invoice,
  type InvoiceListItem,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../../kernel/index.ts';
import * as invoices from './public.ts';
import {
  contentOf,
  createContact,
  finalize,
  item,
  organization,
  readInvoice,
  readyDraft,
  setUpCompany,
  startInvoicesBed,
  type InvoicesBed,
  type TestContact,
} from './testing.ts';

let t: InvoicesBed;
let holzwerk: TestContact;
let moewe: TestContact;
/** Overdue: invoice date 2027-02-01, due 2027-02-15 (today is 2027-03-05). */
let overdue: Invoice;
/** Open, due 2027-03-19; its subject starts with a formula character. */
let open: Invoice;
/** Paid later by the tests of `public.ts`. */
let toPay: Invoice;
let draft: Invoice;

const owner = () => t.sessions.owner;
const inA = <T>(fn: (ctx: Ctx) => Promise<T>): Promise<T> =>
  t.bed.inWorkspace(t.bed.workspaces.a, fn);

const list = async (query: string): Promise<{ items: InvoiceListItem[]; next: string | null }> => {
  const response = await t.call('GET', `?${query}`, { session: t.sessions.readonly });
  expect(response.status).toBe(200);
  const page = invoiceListResponseSchema.parse(await response.json());
  return { items: page.items, next: page.nextCursor ?? null };
};

beforeAll(async () => {
  t = await startInvoicesBed();
  const a = t.bed.workspaces.a;
  await setUpCompany(t, a);
  holzwerk = await createContact(t, a, organization({ number: 'K-1001' }));
  moewe = await createContact(
    t,
    a,
    organization({ number: 'K-1002', organizationName: 'Gästehaus Möwe' }),
  );

  overdue = await readInvoice(
    await finalize(
      t,
      owner(),
      await readyDraft(t, owner(), holzwerk.id, {
        invoiceDate: '2027-02-01',
        serviceDate: '2027-02-01',
        subject: 'Wartung Januar',
      }),
    ),
  );
  open = await readInvoice(
    await finalize(
      t,
      owner(),
      await readyDraft(t, owner(), moewe.id, {
        subject: '=SUMME(A1)',
        items: [item({ quantityMilli: 1000, unitPriceCents: 12000 })],
      }),
    ),
  );
  toPay = await readInvoice(
    await finalize(
      t,
      owner(),
      await readyDraft(t, owner(), holzwerk.id, {
        subject: 'Hosting März',
        items: [item({ quantityMilli: 1000, unitPriceCents: 50000 })],
      }),
    ),
  );
  draft = await readyDraft(t, owner(), moewe.id, { subject: 'Entwurf Möwe' });
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('list and sums (INV-01/02)', () => {
  it('the tabs: every list matches its count; overdue is derived', async () => {
    const summary = invoiceSummaryResponseSchema.parse(
      await (await t.call('GET', '/summary', { session: owner() })).json(),
    );
    expect(summary.counts).toEqual({
      all: 4,
      draft: 1,
      open: 3,
      overdue: 1,
      partially_paid: 0,
      paid: 0,
      cancelled: 0,
    });
    expect(summary.openCents).toBe(overdue.grossCents + open.grossCents + toPay.grossCents);
    expect(summary.overdueCents).toBe(overdue.grossCents);

    for (const tab of ['all', 'draft', 'open', 'overdue', 'paid'] as const) {
      const { items } = await list(`tab=${tab}`);
      expect(items, tab).toHaveLength(summary.counts[tab]);
    }
    const overdueTab = await list('tab=overdue');
    expect(overdueTab.items.map((row) => [row.id, row.isOverdue])).toEqual([[overdue.id, true]]);
    expect((await list('tab=draft')).items[0]).toMatchObject({
      id: draft.id,
      number: null,
      recipientName: 'Gästehaus Möwe',
      isOverdue: false,
    });
  });

  it('searches number, recipient and subject; filters by contact and date', async () => {
    expect((await list('q=holzwerk%20wartung')).items.map((row) => row.id)).toEqual([overdue.id]);
    expect((await list(`q=${encodeURIComponent(open.number ?? '')}`)).items).toHaveLength(1);
    expect((await list('q=nirgendwo')).items).toEqual([]);
    const byContact = await list(`contactId=${holzwerk.id}`);
    expect(byContact.items.map((row) => row.id).sort()).toEqual([overdue.id, toPay.id].sort());
    expect((await list('from=2027-02-01&to=2027-02-28')).items.map((row) => row.id)).toEqual([
      overdue.id,
    ]);
  });

  it('sorts and pages with a cursor – every invoice exactly once', async () => {
    const byGross = await list('sort=gross&tab=open');
    expect(byGross.items.map((row) => row.grossCents)).toEqual(
      [overdue.grossCents, open.grossCents, toPay.grossCents].sort((x, y) => x - y),
    );
    const byDate = await list('sort=-date');
    expect(byDate.items.at(-1)?.id).toBe(overdue.id);

    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page = await list(`limit=1&sort=number${cursor ? `&cursor=${cursor}` : ''}`);
      seen.push(...page.items.map((row) => row.id));
      cursor = page.next;
    } while (cursor);
    expect(seen).toHaveLength(4);
    expect(new Set(seen).size).toBe(4);

    const first = await list('limit=1&sort=number');
    const other = await t.call('GET', `?limit=1&sort=gross&cursor=${first.next ?? ''}`, {
      session: owner(),
    });
    expect(other.status).toBe(400);
    const forged = await t.call('GET', '?cursor=nicht-echt', { session: owner() });
    expect(forged.status).toBe(400);
  });

  it('export: CSV without drafts, formula cells defused (docs/security.md §6)', async () => {
    const response = await t.call('GET', '/export', { session: t.sessions.readonly });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/csv; charset=utf-8');
    expect(response.headers.get('Content-Disposition')).toContain('rechnungen.csv');
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder().decode(bytes);
    const lines = text.split('\r\n').filter(Boolean);
    expect(lines[0]).toBe(
      'Nummer;Rechnungsdatum;Fällig am;Kundennummer;Empfänger;Betreff;Leistungsort;Status;Überfällig;Brutto (EUR);Offen (EUR)',
    );
    expect(lines).toHaveLength(4);
    expect(text).not.toContain('Entwurf Möwe');
    expect(text).toContain(";'=SUMME(A1);");
    const overdueLine = lines.find((line) => line.startsWith(`${overdue.number ?? ''};`));
    expect(overdueLine).toBe(
      `${overdue.number ?? ''};01.02.2027;15.02.2027;K-1001;Tischlerei Holzwerk GmbH;Wartung Januar;Inland;Offen;ja;255,00;255,00`,
    );
  });
});

describe('public.ts', () => {
  const eventTypes = async (invoiceId: string) =>
    (
      await inA((ctx) =>
        ctx.db
          .select({ type: schema.outboxEvents.type, payload: schema.outboxEvents.payload })
          .from(schema.outboxEvents)
          .where(eq(schema.outboxEvents.entityId, invoiceId))
          .orderBy(asc(schema.outboxEvents.occurredAt)),
      )
    ).map((event) => event.type);

  it('R-RE-07: payments change only the open amount and the status', async () => {
    const part = await inA((ctx) => invoices.applyPayment(ctx, toPay.id, 20000));
    expect(part).toMatchObject({ status: 'partially_paid', openCents: 30000 });
    await expect(inA((ctx) => invoices.applyPayment(ctx, toPay.id, 30001))).rejects.toMatchObject({
      code: 'INVOICE_OPEN_AMOUNT_EXCEEDED',
    });
    const paid = await inA((ctx) => invoices.applyPayment(ctx, toPay.id, 30000));
    expect(paid).toMatchObject({ status: 'paid', openCents: 0 });
    expect({
      ...paid,
      status: toPay.status,
      openCents: toPay.openCents,
      updatedAt: toPay.updatedAt,
    }).toEqual(toPay);

    const back = await inA((ctx) => invoices.revertPayment(ctx, toPay.id, 5000));
    expect(back).toMatchObject({ status: 'partially_paid', openCents: 5000 });
    await expect(
      inA((ctx) => invoices.revertPayment(ctx, toPay.id, toPay.grossCents)),
    ).rejects.toMatchObject({ code: 'INVOICE_OPEN_AMOUNT_EXCEEDED' });
    await expect(inA((ctx) => invoices.applyPayment(ctx, toPay.id, 0))).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
    });
    await expect(inA((ctx) => invoices.applyPayment(ctx, draft.id, 100))).rejects.toMatchObject({
      code: 'INVOICE_NOT_FINALIZED',
    });
    await inA((ctx) => invoices.applyPayment(ctx, toPay.id, 5000));

    expect(await eventTypes(toPay.id)).toEqual([
      'invoice.draft_created',
      'invoice.finalized',
      'invoice.open_amount_changed',
      'invoice.open_amount_changed',
      'invoice.paid',
      'invoice.open_amount_changed',
      'invoice.open_amount_changed',
      'invoice.paid',
    ]);
    const summary = invoiceSummaryResponseSchema.parse(
      await (await t.call('GET', '/summary', { session: owner() })).json(),
    );
    expect(summary.counts.paid).toBe(1);
  });

  it('countDraftsDated: drafts dated in the period (the year-end check of 4.2)', async () => {
    const day = draft.invoiceDate;
    if (day === null) throw new Error('the draft has a date');
    expect(
      await inA((ctx) => invoices.countDraftsDated(ctx, { from: day, to: day })),
    ).toBeGreaterThanOrEqual(1);
    expect(
      await inA((ctx) => invoices.countDraftsDated(ctx, { from: '2031-01-01', to: '2031-12-31' })),
    ).toBe(0);
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) =>
        invoices.countDraftsDated(ctx, { from: day, to: day }),
      ),
    ).toBe(0);
  });

  it('open invoices: earliest due first, drafts and paid ones left out', async () => {
    const rows = await inA((ctx) => invoices.listOpenInvoices(ctx));
    expect(rows.map((row) => row.id)).toEqual([overdue.id, open.id]);
    const ofContact = await inA((ctx) => invoices.listOpenInvoices(ctx, { contactId: moewe.id }));
    expect(ofContact.map((row) => row.id)).toEqual([open.id]);
  });

  it('R-RE-09: the first sending is marked once', async () => {
    const first = new Date('2027-03-05T10:00:00.000Z');
    const sent = await inA((ctx) => invoices.markSent(ctx, open.id, first));
    expect(sent.firstSentAt).toBe(first.toISOString());
    const again = await inA((ctx) =>
      invoices.markSent(ctx, open.id, new Date('2027-03-06T10:00:00.000Z')),
    );
    expect(again.firstSentAt).toBe(first.toISOString());
    await expect(inA((ctx) => invoices.markSent(ctx, draft.id, first))).rejects.toMatchObject({
      code: 'INVOICE_NOT_FINALIZED',
    });
  });

  it('R-RE-05: the stored PDF, unchanged', async () => {
    const pdf = await inA((ctx) => invoices.getInvoicePdf(ctx, open.id));
    expect(createHash('sha256').update(pdf.bytes).digest('hex')).toBe(open.pdf?.sha256);
    await expect(inA((ctx) => invoices.getInvoicePdf(ctx, draft.id))).rejects.toMatchObject({
      code: 'INVOICE_NOT_FINALIZED',
    });
  });

  it('a draft from another module (e.g. recurring invoices) is an ordinary draft', async () => {
    const created = await inA((ctx) =>
      invoices.createDraft(ctx, { ...contentOf(open), invoiceDate: null }, 'recurring'),
    );
    expect(created).toMatchObject({ status: 'draft', number: null, revision: 1 });
    expect(created.grossCents).toBe(open.grossCents);
    const events = await inA((ctx) =>
      ctx.db
        .select({ payload: schema.outboxEvents.payload })
        .from(schema.outboxEvents)
        .where(eq(schema.outboxEvents.entityId, created.id)),
    );
    expect(events.map((event) => event.payload)).toEqual([
      { invoiceId: created.id, kind: 'invoice', contactId: moewe.id, source: 'recurring' },
    ]);
    expect(await inA((ctx) => invoices.getInvoice(ctx, created.id))).toEqual(created);
    // Another workspace does not see it.
    expect(
      await t.bed.inWorkspace(t.bed.workspaces.b, (ctx) => invoices.getInvoice(ctx, created.id)),
    ).toBeNull();
  });
});
