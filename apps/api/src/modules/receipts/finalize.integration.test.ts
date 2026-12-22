// Check, finalize, immutability and cancel of receipts. Real PostgreSQL through the testbed.
import { receiptCheckResponseSchema, type ReceiptCheckFinding } from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyPayment, listReverseChargeOfYear } from './public.ts';
import {
  archiveCategory,
  auditOf,
  CATEGORY_KEYS,
  categoryId,
  contentOf,
  createContact,
  errorOf,
  eventsOf,
  finalize,
  finalized,
  item,
  newDraft,
  pdf,
  readReceipt,
  readUpload,
  readyDraft,
  save,
  sqlStateOf,
  startReceiptsBed,
  uploadForm,
  type ReceiptsBed,
} from './testing.ts';

let t: ReceiptsBed;
let office: string;
let hospitality: string;
let income: string;
const owner = () => t.sessions.owner;
const inA = <T>(fn: Parameters<ReceiptsBed['bed']['inWorkspace']>[1]) =>
  t.bed.inWorkspace(t.bed.workspaces.a, fn) as Promise<T>;

beforeAll(async () => {
  t = await startReceiptsBed();
  const a = t.bed.workspaces.a;
  office = await categoryId(t, a, CATEGORY_KEYS.office);
  hospitality = await categoryId(t, a, CATEGORY_KEYS.hospitality);
  income = await categoryId(t, a, CATEGORY_KEYS.income);
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

/** The findings a refused finalize lists, as the body says them. */
async function refusal(response: Response): Promise<ReceiptCheckFinding[]> {
  expect(response.status).toBe(422);
  const error = await errorOf(response);
  expect(error.code).toBe('RECEIPT_INCOMPLETE');
  return (error.details as { findings: ReceiptCheckFinding[] }).findings;
}

const codes = (findings: readonly ReceiptCheckFinding[]) => findings.map((finding) => finding.code);

describe('GET /receipts/:id/check', () => {
  it('an empty draft with a file lists what is missing, in the order of the form', async () => {
    const { receipt } = await readUpload(
      await t.call('POST', '/upload', { session: owner(), form: uploadForm(pdf('leer')) }),
    );
    const response = await t.call('GET', `/${receipt.id}/check`, { session: owner() });
    expect(response.status).toBe(200);
    const check = receiptCheckResponseSchema.parse(await response.json());
    expect(check.ready).toBe(false);
    expect(check.duplicates).toEqual([]);
    expect(check.findings).toEqual([
      { code: 'receipt_date_missing', severity: 'blocker', path: 'receiptDate' },
      { code: 'counterparty_missing', severity: 'blocker', path: 'counterpartyName' },
      { code: 'items_missing', severity: 'blocker', path: 'items' },
    ]);
  });

  it('a complete draft is ready, a future date is only an info', async () => {
    const draft = await readyDraft(t, { changes: { receiptDate: '2027-03-06' } });
    const check = receiptCheckResponseSchema.parse(
      await (await t.call('GET', `/${draft.id}/check`, { session: owner() })).json(),
    );
    expect(check).toEqual({
      ready: true,
      findings: [{ code: 'receipt_date_in_future', severity: 'info', path: 'receiptDate' }],
      duplicates: [],
    });
  });

  it('a finalized receipt has nothing to check: IMMUTABLE', async () => {
    const done = await finalized(t);
    const response = await t.call('GET', `/${done.id}/check`, { session: owner() });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('IMMUTABLE');
  });

  it('RCP-11: the same number of the same other side (blanks and case do not matter) is an info, a cancelled one is not', async () => {
    const contactId = await createContact(t, t.bed.workspaces.a, 'Zahlenwerk KG');
    const first = await finalized(t, {
      changes: { number: 'RE 2027/77', contactId, counterpartyName: 'Zahlenwerk KG' },
    });
    const second = await readyDraft(t, {
      changes: { number: 're2027/77', contactId, counterpartyName: 'Zahlenwerk KG' },
    });
    const check = async (id: string) =>
      receiptCheckResponseSchema.parse(
        await (await t.call('GET', `/${id}/check`, { session: owner() })).json(),
      );
    expect((await check(second.id)).findings).toEqual([
      {
        code: 'duplicate_number',
        severity: 'info',
        path: 'number',
        detail: { receiptId: first.id },
      },
    ]);
    // by name alone, without a contact
    const byName = await readyDraft(t, {
      changes: { number: 'RE2027/77', counterpartyName: '  zahlenwerk kg ' },
    });
    expect(codes((await check(byName.id)).findings)).toEqual([
      'duplicate_number',
      'duplicate_number',
    ]);
    // another other side: no duplicate
    const other = await readyDraft(t, {
      changes: { number: 'RE 2027/77', counterpartyName: 'Ganz Anderer Laden' },
    });
    expect((await check(other.id)).findings).toEqual([]);
    // a cancelled receipt does not count
    await t.call('POST', `/${first.id}/cancel`, { session: owner(), body: { reason: 'Doppelt' } });
    const remaining = (await check(second.id)).findings.map((finding) => finding.detail?.receiptId);
    expect(remaining).toEqual([byName.id]);
    // and a duplicate never blocks
    expect((await finalize(t, second)).status).toBe(200);
  });
});

describe('POST /receipts/:id/finalize', () => {
  it('R-BEL-01: without date, other side and item the answer is 422 with exactly these findings', async () => {
    const { receipt } = await readUpload(
      await t.call('POST', '/upload', { session: owner(), form: uploadForm(pdf('fertig')) }),
    );
    const response = await finalize(t, receipt);
    expect(response.status).toBe(422);
    expect(await errorOf(response)).toMatchObject({
      code: 'RECEIPT_INCOMPLETE',
      details: {
        findings: [
          { code: 'receipt_date_missing', severity: 'blocker', path: 'receiptDate' },
          { code: 'counterparty_missing', severity: 'blocker', path: 'counterpartyName' },
          { code: 'items_missing', severity: 'blocker', path: 'items' },
        ],
      },
    });
    // nothing changed, no event
    expect(
      (await readReceipt(await t.call('GET', `/${receipt.id}`, { session: owner() }))).status,
    ).toBe('draft');
    expect(await eventsOf(t, receipt.id, 'receipt.finalized')).toHaveLength(0);
  });

  it('R-BEL-01: an item without category or without amount blocks, the paths name the line', async () => {
    const draft = await readyDraft(t, {
      changes: { items: [item(office, 1000), item(null, 500), item(office, null)] },
    });
    expect(await refusal(await finalize(t, draft))).toEqual([
      { code: 'item_category_missing', severity: 'blocker', path: 'items.1.categoryId' },
      { code: 'item_amount_missing', severity: 'blocker', path: 'items.2.amountCents' },
    ]);
  });

  it('R-BEL-01: an income category on an expense, and an archived category, block', async () => {
    const wrong = await readyDraft(t, { changes: { items: [item(income, 1000)] } });
    expect(codes(await refusal(await finalize(t, wrong)))).toEqual(['item_category_direction']);

    const own = await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.rent);
    const archived = await readyDraft(t, { changes: { items: [item(own, 1000)] } });
    await archiveCategory(t, t.bed.workspaces.a, own);
    expect(await refusal(await finalize(t, archived))).toEqual([
      { code: 'item_category_archived', severity: 'blocker', path: 'items.0.categoryId' },
    ]);
  });

  it('R-BEL-01/R-BEL-03: finalizing makes an open receipt with the sum, one event without names, an audit entry', async () => {
    const draft = await readyDraft(t, {
      changes: {
        number: 'GEHEIM-4711',
        counterpartyName: 'Verschwiegen & Söhne',
        notes: 'vertrauliche Notiz',
        items: [item(office, 2380), item(office, 1120)],
      },
    });
    const response = await finalize(t, draft);
    const receipt = await readReceipt(response);
    expect(receipt).toMatchObject({
      status: 'open',
      grossCents: 3500,
      openCents: 3500,
      isOverdue: false,
      reverseChargeResult: null,
    });
    expect(receipt.finalizedAt).not.toBeNull();

    const row = await inA<{ retainUntil: string | null; fileSha256: string | null }>(
      async (ctx) => {
        const [found] = await ctx.db
          .select()
          .from(schema.receipts)
          .where(eq(schema.receipts.id, draft.id));
        if (!found) throw new Error('missing');
        return found;
      },
    );
    expect(row.retainUntil).toBe('2035-12-31');

    const events = await eventsOf(t, draft.id, 'receipt.finalized');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({
      receiptId: draft.id,
      direction: 'expense',
      contactId: null,
      receiptDate: '2027-03-04',
      dueDate: null,
      grossCents: 3500,
      paymentMethod: 'bank',
      paidOn: null,
      sourceTransactionId: null,
      reverseCharge: 'none',
      fileId: draft.file?.id,
    });
    const audit = await auditOf(t, draft.id);
    expect(audit.map((entry) => entry.summary).sort()).toEqual([
      'Ausgabenbeleg festgeschrieben',
      'Entwurf eines Ausgabenbelegs angelegt',
    ]);
    // texts are data: no event and no audit entry carries them
    const everything = JSON.stringify([events, audit, await eventsOf(t, draft.id)]);
    for (const secret of ['GEHEIM-4711', 'Verschwiegen', 'vertrauliche', draft.file?.name ?? 'x']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('R-BEL-04/R-BEL-10: the final items keep the stated tax and the private part', async () => {
    const draft = await readyDraft(t, {
      changes: {
        items: [
          item(office, 4990, { privateSharePct: 30, statedTax: { rateBp: 1900, cents: 797 } }),
        ],
      },
    });
    const receipt = await readReceipt(await finalize(t, draft));
    expect(receipt.items[0]).toMatchObject({
      amountCents: 4990,
      privateCents: 1497,
      statedTax: { rateBp: 1900, cents: 797 },
    });
    expect(receipt.grossCents).toBe(4990);
  });

  it('R-BEL-06: cash without the day of payment blocks, with it the receipt stays open (3.1 pays it)', async () => {
    const draft = await readyDraft(t, { changes: { paymentMethod: 'cash' } });
    expect(await refusal(await finalize(t, draft))).toEqual([
      { code: 'paid_on_missing', severity: 'blocker', path: 'paidOn' },
    ]);
    const saved = await save(t, draft, { paidOn: '2027-03-04' });
    const receipt = await readReceipt(await finalize(t, saved));
    expect(receipt).toMatchObject({
      status: 'open',
      openCents: 4990,
      paymentMethod: 'cash',
      paidOn: '2027-03-04',
    });
    const [event] = await eventsOf(t, draft.id, 'receipt.finalized');
    expect(event?.payload).toMatchObject({ paymentMethod: 'cash', paidOn: '2027-03-04' });
    const privateDraft = await readyDraft(t, { changes: { paymentMethod: 'private' } });
    expect(codes(await refusal(await finalize(t, privateDraft)))).toEqual(['paid_on_missing']);
  });

  it('R-BEL-06: a bank payment with a day of payment blocks', async () => {
    const draft = await readyDraft(t, { changes: { paymentMethod: 'bank', paidOn: '2027-03-04' } });
    expect(await refusal(await finalize(t, draft))).toEqual([
      { code: 'paid_on_unexpected', severity: 'blocker', path: 'paidOn' },
    ]);
  });

  it('R-BEL-09: one end of a service period blocks; day and period together cannot even be saved', async () => {
    const draft = await readyDraft(t, { changes: { servicePeriodStart: '2027-03-01' } });
    expect(await refusal(await finalize(t, draft))).toEqual([
      { code: 'service_period_invalid', severity: 'blocker', path: 'servicePeriodEnd' },
    ]);
    const both = await t.call('PUT', `/${draft.id}`, {
      session: owner(),
      body: {
        revision: draft.revision,
        content: { ...contentOf(draft), serviceDate: '2027-03-01', servicePeriodEnd: '2027-03-31' },
      },
    });
    expect(both.status).toBe(400);
    const good = await save(t, draft, {
      servicePeriodStart: '2027-03-01',
      servicePeriodEnd: '2027-03-31',
    });
    expect((await finalize(t, good)).status).toBe(200);
  });

  it('R-EUR-10: a category with required details blocks once per missing detail', async () => {
    const draft = await readyDraft(t, {
      categoryKey: CATEGORY_KEYS.hospitality,
      changes: { items: [item(hospitality, 8000, { details: { occasion: 'Projektstart' } })] },
    });
    expect(await refusal(await finalize(t, draft))).toEqual([
      {
        code: 'item_detail_missing',
        severity: 'blocker',
        path: 'items.0.details.participants',
        detail: { key: 'participants' },
      },
      {
        code: 'item_detail_missing',
        severity: 'blocker',
        path: 'items.0.details.place',
        detail: { key: 'place' },
      },
    ]);
    const complete = await save(t, draft, {
      items: [
        item(hospitality, 8000, {
          details: {
            occasion: 'Projektstart',
            participants: 'Frau Berger, Herr Madsen',
            place: 'Kiel',
          },
        }),
      ],
    });
    const receipt = await readReceipt(await finalize(t, complete));
    expect(receipt.items[0]?.details).toEqual({
      occasion: 'Projektstart',
      participants: 'Frau Berger, Herr Madsen',
      place: 'Kiel',
    });
  });

  it('R-KU-09: § 13b – 20,00 € for a service on 14.05.2027 → base 2000, tax 380, quarter 2027-Q2', async () => {
    const draft = await readyDraft(t, {
      changes: {
        reverseCharge: 'eu',
        serviceDate: '2027-05-14',
        items: [item(await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.software), 2000)],
      },
    });
    const receipt = await readReceipt(await finalize(t, draft));
    expect(receipt.reverseChargeResult).toEqual({
      baseCents: 2000,
      taxCents: 380,
      period: '2027-Q2',
      assumptions: [],
    });
    // no tax is deducted: the amount stays the expense
    expect(receipt.grossCents).toBe(2000);
    const [event] = await eventsOf(t, draft.id, 'receipt.finalized');
    expect(event?.payload).toMatchObject({ reverseCharge: 'eu' });
  });

  it('R-KU-09: at a service period its end counts; without any service date the invoice date stands in, marked', async () => {
    const software = await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.software);
    const period = await readyDraft(t, {
      changes: {
        reverseCharge: 'eu',
        receiptDate: '2027-04-20',
        servicePeriodStart: '2027-03-15',
        servicePeriodEnd: '2027-04-15',
        items: [item(software, 1050)],
      },
    });
    expect((await readReceipt(await finalize(t, period))).reverseChargeResult).toEqual({
      baseCents: 1050,
      taxCents: 200,
      period: '2027-Q2',
      assumptions: [],
    });
    const none = await readyDraft(t, {
      changes: { reverseCharge: 'eu', items: [item(software, 2000)] },
    });
    expect((await readReceipt(await finalize(t, none))).reverseChargeResult).toEqual({
      baseCents: 2000,
      taxCents: 380,
      period: '2027-Q1',
      assumptions: ['service_date_missing'],
    });
  });

  it('R-KU-09: third country – the invoice decides, at the latest the end of the next month', async () => {
    const software = await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.software);
    // Hosting for March 2027, invoice of 03.04.2027 → Q2/2027, tax 19,00 €.
    const hosting = await readyDraft(t, {
      changes: {
        reverseCharge: 'third_country',
        receiptDate: '2027-04-03',
        servicePeriodStart: '2027-03-01',
        servicePeriodEnd: '2027-03-31',
        items: [item(software, 10_000)],
      },
    });
    expect((await readReceipt(await finalize(t, hosting))).reverseChargeResult).toEqual({
      baseCents: 10_000,
      taxCents: 1900,
      period: '2027-Q2',
      assumptions: [],
    });
    // Service on 30.09.2027, invoice only on 20.11.2027 → at the latest 31.10.2027 → Q4/2027.
    const late = await readyDraft(t, {
      changes: {
        reverseCharge: 'third_country',
        receiptDate: '2027-11-20',
        serviceDate: '2027-09-30',
        items: [item(software, 10_000)],
      },
    });
    expect((await readReceipt(await finalize(t, late))).reverseChargeResult?.period).toBe(
      '2027-Q4',
    );
  });

  it('R-BEL-05/R-KU-09: in foreign currency the base entered in EUR counts; without it the result is provisional', async () => {
    const software = await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.software);
    const original = { amountCents: 10_000, currency: 'USD' };
    const withBase = await readyDraft(t, {
      changes: {
        reverseCharge: 'third_country',
        receiptDate: '2027-05-20',
        serviceDate: '2027-05-14',
        original,
        reverseChargeBaseCents: 9310,
        items: [item(software, 9200)],
      },
    });
    const done = await readReceipt(await finalize(t, withBase));
    expect(done.reverseChargeResult).toEqual({
      baseCents: 9310,
      taxCents: 1769,
      period: '2027-Q2',
      assumptions: [],
    });
    expect(done).toMatchObject({
      grossCents: 9200,
      reverseChargeBaseCents: 9310,
      exchangeRate: '1.086957',
      exchangeRateSource: 'estimated',
    });

    const without = await readyDraft(t, {
      changes: {
        reverseCharge: 'third_country',
        receiptDate: '2027-05-20',
        serviceDate: '2027-05-14',
        original,
        items: [item(software, 9200)],
      },
    });
    const check = await t.call('GET', `/${without.id}/check`, { session: t.sessions.owner });
    expect(((await check.json()) as { findings: unknown[] }).findings).toContainEqual({
      code: 'reverse_charge_base_missing',
      severity: 'info',
      path: 'reverseChargeBaseCents',
    });
    expect((await readReceipt(await finalize(t, without))).reverseChargeResult).toEqual({
      baseCents: 9200,
      taxCents: 1748,
      period: '2027-Q2',
      assumptions: ['exchange_rate_estimated'],
    });
    const rows = await inA<{ id: string; provisional: boolean }[]>((ctx) =>
      listReverseChargeOfYear(ctx, 2027),
    );
    expect(rows.find((row) => row.id === without.id)?.provisional).toBe(true);
    expect(rows.find((row) => row.id === withBase.id)?.provisional).toBe(false);
  });

  it('R-KU-09: § 13b on an income receipt blocks', async () => {
    const draft = await readyDraft(t, {
      changes: {
        direction: 'income',
        reverseCharge: 'eu',
        serviceDate: '2027-05-14',
        items: [item(income, 2000)],
      },
    });
    expect(await refusal(await finalize(t, draft))).toEqual([
      { code: 'reverse_charge_income', severity: 'blocker', path: 'reverseCharge' },
    ]);
  });

  it('R-GOBD-09: an own receipt without a file needs occasion and reason', async () => {
    const draft = await newDraft(t, owner(), { source: 'self_made' });
    const filled = await save(t, draft, {
      counterpartyName: 'Parkhaus am Hafen',
      items: [item(await categoryId(t, t.bed.workspaces.a, CATEGORY_KEYS.office), 350)],
    });
    expect(await refusal(await finalize(t, filled))).toEqual([
      { code: 'file_missing', severity: 'blocker', path: 'file' },
    ]);
    const ready = await save(t, filled, {
      selfMade: {
        occasion: 'Parkgebühr Kundentermin',
        reason: 'Der Automat gibt keine Quittung aus',
      },
    });
    const receipt = await readReceipt(await finalize(t, ready));
    expect(receipt).toMatchObject({
      status: 'open',
      source: 'self_made',
      file: null,
      selfMade: {
        occasion: 'Parkgebühr Kundentermin',
        reason: 'Der Automat gibt keine Quittung aus',
      },
    });
  });

  it('a draft without a file and without an own receipt text cannot be finalized', async () => {
    const draft = await newDraft(t);
    const filled = await save(t, draft, {
      receiptDate: '2027-03-04',
      counterpartyName: 'Kiosk',
      items: [item(office, 100)],
    });
    expect(codes(await refusal(await finalize(t, filled)))).toEqual(['file_missing']);
  });

  it('a stale revision → RECEIPT_DRAFT_STALE', async () => {
    const draft = await readyDraft(t);
    const response = await t.call('POST', `/${draft.id}/finalize`, {
      session: owner(),
      body: { revision: draft.revision + 5 },
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('RECEIPT_DRAFT_STALE');
  });

  it('refuses a body without a revision', async () => {
    const draft = await readyDraft(t);
    const response = await t.call('POST', `/${draft.id}/finalize`, { session: owner(), body: {} });
    expect(response.status).toBe(400);
  });

  it('R-BEL-03: two finalizations of the same draft at once → exactly one event, both answers are the receipt', async () => {
    const draft = await readyDraft(t);
    const answers = await Promise.all(Array.from({ length: 8 }, () => finalize(t, draft)));
    for (const answer of answers) expect(answer.status).toBe(200);
    const bodies = await Promise.all(answers.map((answer) => readReceipt(answer.clone())));
    expect(new Set(bodies.map((body) => body.finalizedAt)).size).toBe(1);
    expect(await eventsOf(t, draft.id, 'receipt.finalized')).toHaveLength(1);
  });

  it('an Idempotency-Key repeated gives the same answer and no second event; another request with it is refused', async () => {
    const draft = await readyDraft(t);
    const headers = { 'Idempotency-Key': 'receipt-finalize-0001' };
    const first = await finalize(t, draft, owner(), headers);
    const second = await finalize(t, draft, owner(), headers);
    expect(second.status).toBe(first.status);
    expect(await second.json()).toEqual(await first.json());
    expect(await eventsOf(t, draft.id, 'receipt.finalized')).toHaveLength(1);
    const other = await readyDraft(t);
    const reused = await finalize(t, other, owner(), headers);
    expect(reused.status).toBe(409);
    expect((await errorOf(reused)).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });
});

describe('a finalized receipt is immutable (R-BEL-03)', () => {
  it('PUT, DELETE and the file routes answer with the business error', async () => {
    const done = await finalized(t);
    const calls = [
      t.call('PUT', `/${done.id}`, {
        session: owner(),
        body: { revision: done.revision, content: { ...contentOf(done), number: 'neu' } },
      }),
      t.call('DELETE', `/${done.id}`, { session: owner() }),
      t.call('PUT', `/${done.id}/file`, { session: owner(), form: uploadForm(pdf('andere')) }),
      t.call('DELETE', `/${done.id}/file`, { session: owner() }),
    ];
    for (const response of await Promise.all(calls)) {
      expect(response.status).toBe(409);
      expect((await errorOf(response)).code).toBe('IMMUTABLE');
    }
    const again = await readReceipt(await t.call('GET', `/${done.id}`, { session: owner() }));
    expect(again).toEqual(done);
  });

  it('a direct UPDATE or DELETE in the database fails with BJ001 – on the receipt and on its items', async () => {
    const done = await finalized(t);
    const attempts = [
      (ctx: Parameters<Parameters<typeof inA>[0]>[0]) =>
        ctx.db
          .update(schema.receipts)
          .set({ counterpartyName: 'Fälschung' })
          .where(eq(schema.receipts.id, done.id)),
      (ctx: Parameters<Parameters<typeof inA>[0]>[0]) =>
        ctx.db
          .update(schema.receipts)
          .set({ grossCents: 1, openCents: 1 })
          .where(eq(schema.receipts.id, done.id)),
      (ctx: Parameters<Parameters<typeof inA>[0]>[0]) =>
        ctx.db.delete(schema.receipts).where(eq(schema.receipts.id, done.id)),
      (ctx: Parameters<Parameters<typeof inA>[0]>[0]) =>
        ctx.db
          .update(schema.receiptItems)
          .set({ amountCents: 1 })
          .where(eq(schema.receiptItems.receiptId, done.id)),
      (ctx: Parameters<Parameters<typeof inA>[0]>[0]) =>
        ctx.db.delete(schema.receiptItems).where(eq(schema.receiptItems.receiptId, done.id)),
    ];
    for (const attempt of attempts) {
      const error = await inA((ctx) => attempt(ctx)).then(
        () => null,
        (caught: unknown) => caught,
      );
      expect(sqlStateOf(error)).toBe('BJ001');
    }
  });
});

describe('POST /receipts/:id/cancel', () => {
  it('R-BEL-03: cancels an unpaid receipt with a reason; the open amount reads 0, a second cancel is refused', async () => {
    const done = await finalized(t);
    const response = await t.call('POST', `/${done.id}/cancel`, {
      session: owner(),
      body: { reason: '  Falsche Kategorie  ' },
    });
    expect(response.status).toBe(200);
    const { receipt, draft } = (await response.json()) as {
      receipt: {
        status: string;
        cancelReason: string;
        cancelledAt: string;
        openCents: number;
        grossCents: number;
        isOverdue: boolean;
      };
      draft: unknown;
    };
    expect(draft).toBeNull();
    expect(receipt).toMatchObject({
      status: 'cancelled',
      cancelReason: 'Falsche Kategorie',
      openCents: 0,
      grossCents: 4990,
      isOverdue: false,
    });
    expect(receipt.cancelledAt).toBeTruthy();
    const events = await eventsOf(t, done.id, 'receipt.cancelled');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toEqual({ receiptId: done.id, replacementId: null });
    expect(JSON.stringify(events)).not.toContain('Falsche Kategorie');

    const again = await t.call('POST', `/${done.id}/cancel`, {
      session: owner(),
      body: { reason: 'Nochmal' },
    });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('RECEIPT_ALREADY_CANCELLED');

    // a cancelled receipt stays as it is: the database refuses any change
    const error = await inA((ctx) =>
      ctx.db
        .update(schema.receipts)
        .set({ status: 'open', cancelledAt: null, cancelReason: null })
        .where(eq(schema.receipts.id, done.id)),
    ).then(
      () => null,
      (caught: unknown) => caught,
    );
    expect(sqlStateOf(error)).toBe('BJ001');
  });

  it('a draft cannot be cancelled, an empty reason is refused', async () => {
    const draft = await readyDraft(t);
    const response = await t.call('POST', `/${draft.id}/cancel`, {
      session: owner(),
      body: { reason: 'Test' },
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('RECEIPT_NOT_FINALIZED');
    for (const body of [{ reason: '   ' }, {}, { reason: 'x'.repeat(501) }]) {
      const refused = await t.call('POST', `/${draft.id}/cancel`, { session: owner(), body });
      expect(refused.status).toBe(400);
    }
  });

  it('R-BEL-03: a receipt with a payment cannot be cancelled', async () => {
    const done = await finalized(t);
    await inA((ctx) => applyPayment(ctx, done.id, 1000));
    const response = await t.call('POST', `/${done.id}/cancel`, {
      session: owner(),
      body: { reason: 'Test' },
    });
    expect(response.status).toBe(409);
    expect((await errorOf(response)).code).toBe('RECEIPT_HAS_PAYMENTS');
    const current = await readReceipt(await t.call('GET', `/${done.id}`, { session: owner() }));
    expect(current.status).toBe('partially_paid');
  });

  it('R-BEL-03: "enter again" makes a draft with the same content and the same file in the same transaction', async () => {
    const contactId = await createContact(t, t.bed.workspaces.a, 'Wiederholung GmbH');
    const done = await finalized(t, {
      changes: {
        contactId,
        number: 'W-1',
        tags: ['büro'],
        notes: 'Notiz',
        items: [
          item(office, 2380, { privateSharePct: 10, description: 'Papier' }),
          item(office, 1120),
        ],
      },
    });
    const response = await t.call('POST', `/${done.id}/cancel`, {
      session: owner(),
      body: { reason: 'Betrag falsch erfasst', reenter: true },
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      receipt: { id: string; status: string };
      draft: unknown;
    };
    const draft = await readReceipt(new Response(JSON.stringify(body.draft), { status: 200 }));
    expect(body.receipt).toMatchObject({ id: done.id, status: 'cancelled' });
    expect(draft).toMatchObject({
      status: 'draft',
      revision: 1,
      replacesReceiptId: done.id,
      source: done.source,
      contactId,
      number: 'W-1',
      tags: ['büro'],
      notes: 'Notiz',
      grossCents: 3500,
    });
    expect(draft.file).toEqual(done.file);
    expect(contentOf(draft).items).toEqual(contentOf(done).items);
    expect((await eventsOf(t, draft.id, 'receipt.draft_created'))[0]?.payload).toMatchObject({
      replacesReceiptId: done.id,
    });
    expect((await eventsOf(t, done.id, 'receipt.cancelled'))[0]?.payload).toEqual({
      receiptId: done.id,
      replacementId: draft.id,
    });
    // the new draft can be finalized – and names the cancelled receipt as the one with the same file
    const check = receiptCheckResponseSchema.parse(
      await (await t.call('GET', `/${draft.id}/check`, { session: owner() })).json(),
    );
    expect(check.findings).toEqual([
      { code: 'duplicate_file', severity: 'info', path: 'file', detail: { receiptId: done.id } },
    ]);
    expect((await finalize(t, draft)).status).toBe(200);
  });
});
