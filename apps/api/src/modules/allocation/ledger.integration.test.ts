// The payment of finalized receipts (R-BEL-06, R-BEL-07, RCP-09), the ten-day rule (R-EUR-06),
// the sums for the EÜR, the public interface and the consistency check.
// Real PostgreSQL; invented data only.
import { allocationResultSchema, type AllocationResult, type Receipt } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import { checkConsistency, consistencyJob, findInconsistencies } from './consistency.ts';
import { allocationModule } from './module.ts';
import {
  isYearLocked,
  listAllocationsFor,
  listRecognizedParts,
  lockYear,
  sumByCategory,
} from './public.ts';
import { bookPaymentOnFinalize } from './receipt-payment.ts';
import {
  categoryId,
  createLine,
  eventsOf,
  eventsOfType,
  finalizedReceipt,
  getReceipt,
  getTransaction,
  readJson,
  setUpCompany,
  startAllocationBed,
  systemAccountId,
  type AllocationBed,
  type ReceiptInput,
} from './testing.ts';

let t: AllocationBed;

beforeAll(async () => {
  t = await startAllocationBed();
  await setUpCompany(t, t.bed.workspaces.a);
});

afterAll(async () => {
  await t.bed.close();
});

const category = (key: string) => categoryId(t, key);

/** Delivers `receipt.finalized` of the receipt to the handler, as the worker would. */
async function deliverFinalized(receipt: Receipt): Promise<void> {
  await t.inA((ctx) =>
    bookPaymentOnFinalize.handle(ctx, {
      id: uuidv7(),
      type: 'receipt.finalized',
      version: 1,
      workspaceId: ctx.workspaceId,
      occurredAt: new Date().toISOString(),
      actor: { kind: 'job', label: 'test' },
      entity: { type: 'receipt', id: receipt.id },
      payload: {
        receiptId: receipt.id,
        direction: receipt.direction,
        contactId: receipt.contactId,
        receiptDate: receipt.receiptDate ?? '2027-03-04',
        dueDate: receipt.dueDate,
        grossCents: receipt.grossCents,
        paymentMethod: receipt.paymentMethod,
        paidOn: receipt.paidOn,
        sourceTransactionId: receipt.sourceTransactionId,
        reverseCharge: receipt.reverseCharge,
        fileId: null,
      },
    }),
  );
}

const reloadReceipt = (id: string): Promise<Receipt> => getReceipt(t, id);

/** Puts money into the cash box, so cash expenses can be paid from it. */
const fillCashBox = async (cents: number) => {
  const accountId = await systemAccountId(t, 'cash');
  await t.inA((ctx) =>
    banking.createManualTransaction(ctx, {
      accountId,
      bookingDate: '2027-01-02',
      direction: 'in',
      amountCents: cents,
      counterpartyName: null,
      reference: 'Bareinlage',
      // R-GOBD-08: the testbed's clock stands in March 2027 – this entry is dated back.
      lateReason: 'Einlage nachgetragen',
    }),
  );
};

describe('the payment of a finalized receipt (R-BEL-06, R-BEL-07)', () => {
  it('R-BEL-06 paid in cash: a cash line on the paid day, allocated – once', async () => {
    await fillCashBox(20000);
    const receipt = await finalizedReceipt(t, { paymentMethod: 'cash', paidOn: '2027-03-04' });

    await deliverFinalized(receipt);
    await deliverFinalized(receipt); // a second delivery books nothing more

    const after = await reloadReceipt(receipt.id);
    expect(after).toMatchObject({ openCents: 0, status: 'paid' });
    const allocations = await t.inA((ctx) => listAllocationsFor(ctx, { receiptId: receipt.id }));
    expect(allocations).toHaveLength(1);
    expect(allocations[0]).toMatchObject({
      kind: 'payment',
      source: 'receipt_payment',
      amountCents: -4990,
      recognizedOn: '2027-03-04',
    });
    const line = await getTransaction(t, allocations[0]?.transactionId ?? '');
    expect(line).toMatchObject({
      accountId: await systemAccountId(t, 'cash'),
      bookingDate: '2027-03-04',
      amountCents: -4990,
      state: 'allocated',
    });
  });

  it('R-BEL-06 the cash box cannot go below 0: nothing is booked, a skip is reported', async () => {
    const receipt = await finalizedReceipt(t, {
      paymentMethod: 'cash',
      paidOn: '2027-03-04',
      items: [{ amountCents: 900_000 }],
    });

    await deliverFinalized(receipt);

    expect((await reloadReceipt(receipt.id)).openCents).toBe(900_000);
    const skipped = await eventsOf(t, receipt.id, 'allocation.receipt_payment_skipped');
    expect(skipped.map((event) => event.payload)).toEqual([
      { receiptId: receipt.id, reason: 'cash_balance_negative' },
    ]);
  });

  it('R-BEL-07 paid privately: expense and deposit on the paid day', async () => {
    const office = await category('office_supplies');
    const receipt = await finalizedReceipt(t, {
      paymentMethod: 'private',
      paidOn: '2027-04-10',
      receiptDate: '2027-04-09',
      items: [{ categoryKey: 'office_supplies', amountCents: 2500 }],
    });

    await deliverFinalized(receipt);

    const allocations = await t.inA((ctx) => listAllocationsFor(ctx, { receiptId: receipt.id }));
    expect(allocations[0]).toMatchObject({ amountCents: -2500, recognizedOn: '2027-04-10' });
    const sums = await t.inA((ctx) => sumByCategory(ctx, { from: '2027-04-01', to: '2027-04-30' }));
    expect(sums).toEqual([
      {
        origin: 'receipt',
        categoryId: office,
        taxableDomestic: null,
        amountCents: -2500,
        privateCents: 0,
        privateAccountCents: 2500,
      },
    ]);
  });

  it('RCP-09 a receipt made from a bank line is settled by that line', async () => {
    const line = await createLine(t, { amountCents: -1999, counterpartyName: 'Muster Druck GmbH' });
    const receipt = await finalizedReceipt(t, {
      number: 'D-77',
      sourceTransactionId: line.id,
      items: [{ categoryKey: 'marketing', amountCents: 1999 }],
    });

    await deliverFinalized(receipt);

    expect((await reloadReceipt(receipt.id)).status).toBe('paid');
    expect(await getTransaction(t, line.id)).toMatchObject({ state: 'allocated', openCents: 0 });
  });

  it('a receipt paid by bank is left for the matching', async () => {
    const receipt = await finalizedReceipt(t);
    await deliverFinalized(receipt);
    expect((await reloadReceipt(receipt.id)).openCents).toBe(4990);
    expect(await t.inA((ctx) => listAllocationsFor(ctx, { receiptId: receipt.id }))).toEqual([]);
  });

  it('the module listens to the events it needs', () => {
    expect(allocationModule.handlers?.map((handler) => handler.event.type).sort()).toEqual([
      'bank.imported',
      'bank.transaction_recorded',
      'receipt.cancelled',
      'receipt.finalized',
    ]);
  });
});

describe('the ten-day rule (R-EUR-06)', () => {
  const december = (changes: ReceiptInput = {}) =>
    finalizedReceipt(t, {
      receiptDate: '2026-12-28',
      dueDate: '2027-01-05',
      isRecurring: true,
      servicePeriod: { start: '2026-12-01', end: '2026-12-31' },
      items: [{ categoryKey: 'software_subscriptions', amountCents: 1500 }],
      ...changes,
    });

  it('R-EUR-06 a recurring December expense paid on 4 January counts on 31 December', async () => {
    const receipt = await december();
    const line = await createLine(t, { amountCents: -1500, bookingDate: '2027-01-04' });

    const done = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations', {
          session: t.sessions.owner,
          body: {
            transactionId: line.id,
            targets: [{ type: 'receipt', id: receipt.id, amountCents: 1500 }],
          },
        }),
        201,
      ),
    );

    expect(done.allocations[0]).toMatchObject({
      recognizedOn: '2026-12-31',
      recognizedReason: 'ten_day_rule',
    });
    const [event] = await eventsOf(t, done.allocations[0]?.id ?? '', 'allocation.created');
    expect(event?.payload).toMatchObject({ tenDayRule: true });
  });

  it('R-EUR-06 the user can opt out: then the booking day counts', async () => {
    const receipt = await december();
    const line = await createLine(t, { amountCents: -1500, bookingDate: '2027-01-04' });

    const done = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations', {
          session: t.sessions.owner,
          body: {
            transactionId: line.id,
            targets: [{ type: 'receipt', id: receipt.id, amountCents: 1500 }],
            applyTenDayRule: false,
          },
        }),
        201,
      ),
    );

    expect(done.allocations[0]).toMatchObject({
      recognizedOn: '2027-01-04',
      recognizedReason: null,
    });
  });

  it('R-EUR-06 not recurring: nothing moves', async () => {
    const receipt = await december({ isRecurring: false });
    const line = await createLine(t, { amountCents: -1500, bookingDate: '2027-01-04' });

    const done = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations', {
          session: t.sessions.owner,
          body: {
            transactionId: line.id,
            targets: [{ type: 'receipt', id: receipt.id, amountCents: 1500 }],
          },
        }),
        201,
      ),
    );

    expect(done.allocations[0]?.recognizedOn).toBe('2027-01-04');
  });
});

describe('the parts of the EÜR', () => {
  it('R-BEL-10 listRecognizedParts: one part per item, sums equal sumByCategory, ten-day flag', async () => {
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2027-08-02',
      items: [
        { categoryKey: 'software_subscriptions', amountCents: 3333, privateSharePct: 50 },
        { categoryKey: 'office_supplies', amountCents: 6667 },
      ],
    });
    const line = await createLine(t, { amountCents: -5000, bookingDate: '2027-08-03' });
    const done = await readJson<AllocationResult>(
      await t.call('POST', '/allocations', {
        session: t.sessions.owner,
        body: {
          transactionId: line.id,
          targets: [{ type: 'receipt', id: receipt.id, amountCents: 5000 }],
        },
      }),
      201,
    );
    const allocationId = done.allocations[0]?.id ?? '';
    const period = { from: '2027-08-01', to: '2027-08-31' };

    const parts = await t.inA((ctx) => listRecognizedParts(ctx, period));

    // Half of the receipt is paid: 1667 + 3333 = 5000 to the cent, the private share apart.
    expect(parts).toEqual([
      expect.objectContaining({
        partId: `${allocationId}:1`,
        allocationId,
        transactionId: line.id,
        receiptId: receipt.id,
        receiptItemId: receipt.items[0]?.id,
        origin: 'receipt',
        amountCents: -833,
        privateCents: -834,
        paidPrivately: false,
        tenDayRule: false,
        reversesAllocationId: null,
      }),
      expect.objectContaining({
        partId: `${allocationId}:2`,
        receiptItemId: receipt.items[1]?.id,
        amountCents: -3333,
        privateCents: 0,
      }),
    ]);
    const total = parts.reduce((sum, part) => sum + part.amountCents + part.privateCents, 0);
    expect(total).toBe(-5000);
    const sums = await t.inA((ctx) => sumByCategory(ctx, period));
    expect(sums.reduce((sum, row) => sum + row.amountCents + row.privateCents, 0)).toBe(total);
  });
});

describe('the sums for the EÜR (R-EUR-01)', () => {
  it('R-BEL-10 a receipt payment is split on its items, the private share apart', async () => {
    const software = await category('software_subscriptions');
    const office = await category('office_supplies');
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2027-05-02',
      items: [
        { categoryKey: 'software_subscriptions', amountCents: 6000, privateSharePct: 50 },
        { categoryKey: 'office_supplies', amountCents: 4000 },
      ],
    });
    const line = await createLine(t, { amountCents: -10000, bookingDate: '2027-05-03' });
    await readJson(
      await t.call('POST', '/allocations', {
        session: t.sessions.owner,
        body: {
          transactionId: line.id,
          targets: [{ type: 'receipt', id: receipt.id, amountCents: 10000 }],
        },
      }),
      201,
    );

    const sums = await t.inA((ctx) => sumByCategory(ctx, { from: '2027-05-01', to: '2027-05-31' }));

    expect(sums).toEqual(
      expect.arrayContaining([
        {
          origin: 'receipt',
          categoryId: software,
          taxableDomestic: null,
          amountCents: -3000,
          privateCents: -3000,
          privateAccountCents: 0,
        },
        {
          origin: 'receipt',
          categoryId: office,
          taxableDomestic: null,
          amountCents: -4000,
          privateCents: 0,
          privateAccountCents: 0,
        },
      ]),
    );
    expect(sums).toHaveLength(2);
  });

  it('R-ZUO-06 a released allocation cancels out within the period', async () => {
    const income = await category('other_income');
    const line = await createLine(t, { amountCents: 4200, bookingDate: '2027-06-03' });
    const booked = allocationResultSchema.parse(
      await readJson(
        await t.call('POST', '/allocations/direct', {
          session: t.sessions.owner,
          body: { transactionId: line.id, categoryId: income },
        }),
        201,
      ),
    );
    const sumsBefore = await t.inA((ctx) =>
      sumByCategory(ctx, { from: '2027-06-01', to: '2027-06-30' }),
    );
    expect(sumsBefore).toEqual([
      {
        origin: 'direct',
        categoryId: income,
        taxableDomestic: null,
        amountCents: 4200,
        privateCents: 0,
        privateAccountCents: 0,
      },
    ]);

    await readJson(
      await t.call('POST', `/allocations/${booked.allocations[0]?.id ?? ''}/reverse`, {
        session: t.sessions.owner,
        body: {},
      }),
      201,
    );
    expect(
      await t.inA((ctx) => sumByCategory(ctx, { from: '2027-06-01', to: '2027-06-30' })),
    ).toEqual([]);
  });
});

describe('public interface', () => {
  it('R-ZUO-08 isYearLocked and lockYear (there is no unlocking)', async () => {
    expect(await t.inA((ctx) => isYearLocked(ctx, 2025))).toBe(false);
    await t.inA((ctx) => lockYear(ctx, 2025));
    expect(await t.inA((ctx) => isYearLocked(ctx, 2025))).toBe(true);
    expect(await t.inA((ctx) => isYearLocked(ctx, 2025), t.bed.workspaces.b)).toBe(false);
    await expect(t.inA((ctx: Ctx) => lockYear(ctx, 1999))).rejects.toThrow(RangeError);
  });
});

describe('the consistency check', () => {
  it('reports a deviation and corrects nothing', async () => {
    const income = await category('other_income');
    const line = await createLine(t, { amountCents: 3300, bookingDate: '2027-07-01' });
    await readJson(
      await t.call('POST', '/allocations/direct', {
        session: t.sessions.owner,
        body: { transactionId: line.id, categoryId: income },
      }),
      201,
    );
    expect(await t.inA((ctx) => checkConsistency(ctx))).toEqual([]);

    // Something outside the rules sets the line open again.
    await t.inA((ctx) =>
      ctx.db
        .update(schema.transactions)
        .set({ openCents: 3300, state: 'open' })
        .where(eq(schema.transactions.id, line.id)),
    );

    await t.inA((ctx) => consistencyJob.handle(ctx, {}));

    const reports = await eventsOfType(t, 'allocation.inconsistency_found');
    expect(reports.map((event) => event.payload)).toEqual([
      { entityType: 'transaction', entityId: line.id, storedOpenCents: 3300, expectedOpenCents: 0 },
    ]);
    // Reading the deviations (year-end check of 4.2) reports nothing again.
    expect(await t.inA((ctx) => findInconsistencies(ctx))).toEqual([
      { entityType: 'transaction', entityId: line.id, storedOpenCents: 3300, expectedOpenCents: 0 },
    ]);
    expect(await eventsOfType(t, 'allocation.inconsistency_found')).toHaveLength(1);
    expect((await getTransaction(t, line.id)).openCents).toBe(3300);
    expect(consistencyJob.cron).toBeDefined();
  });
});

describe('a receipt in foreign currency is settled by its payment (R-BEL-05)', () => {
  const allocateOn = (transactionId: string, target: Record<string, unknown>) =>
    t.call('POST', '/allocations', {
      session: t.sessions.owner,
      body: { transactionId, targets: [{ type: 'receipt', ...target }] },
    });

  it('R-BEL-05: USD 100.00 estimated at 92,00 €, card charged 93,47 € → 93,47 € in the EÜR, nothing open', async () => {
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2027-09-02',
      original: { amountCents: 10_000, currency: 'USD' },
      items: [{ categoryKey: 'software_subscriptions', amountCents: 9_200 }],
    });
    const line = await createLine(t, {
      amountCents: -9_347,
      bookingDate: '2027-09-03',
      original: { amountCents: 10_000, currency: 'USD' },
    });

    // Without the confirmation the receipt stays capped at its estimate.
    const capped = await allocateOn(line.id, { id: receipt.id, amountCents: 9_347 });
    expect(capped.status).toBe(409);

    const done = allocationResultSchema.parse(
      await readJson(
        await allocateOn(line.id, { id: receipt.id, amountCents: 9_347, paidInFull: true }),
        201,
      ),
    );
    expect(done.allocations[0]).toMatchObject({ kind: 'payment', amountCents: -9_347 });
    expect(done.transaction).toMatchObject({ openCents: 0, state: 'allocated' });
    expect(await getReceipt(t, receipt.id)).toMatchObject({
      openCents: 0,
      status: 'paid',
      exchangeRate: '1.069862',
      exchangeRateSource: 'payment',
    });
    const period = { from: '2027-09-01', to: '2027-09-30' };
    const parts = await t.inA((ctx) => listRecognizedParts(ctx, period));
    expect(
      parts
        .filter((part) => part.receiptId === receipt.id)
        .reduce((sum, part) => sum + part.amountCents, 0),
    ).toBe(-9_347);
    const wrong = await t.inA((ctx) => findInconsistencies(ctx));
    expect(wrong.filter((entry) => entry.entityId === receipt.id)).toEqual([]);

    // Releasing the payment reopens the receipt at its estimate with the estimated rate.
    await readJson(
      await t.call('POST', `/allocations/${done.allocations[0]?.id ?? ''}/reverse`, {
        session: t.sessions.owner,
        body: {},
      }),
      201,
    );
    expect(await getReceipt(t, receipt.id)).toMatchObject({
      openCents: 9_200,
      status: 'open',
      exchangeRate: '1.086957',
      exchangeRateSource: 'estimated',
    });
    expect(
      (await t.inA((ctx) => findInconsistencies(ctx))).filter(
        (entry) => entry.entityId === receipt.id,
      ),
    ).toEqual([]);
  });

  it('R-BEL-05: a payment below the estimate closes the receipt when confirmed – no rest, no write-off', async () => {
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2027-09-05',
      original: { amountCents: 10_000, currency: 'USD' },
      items: [{ amountCents: 9_200 }],
    });
    const line = await createLine(t, { amountCents: -9_050, bookingDate: '2027-09-06' });
    await readJson(
      await allocateOn(line.id, { id: receipt.id, amountCents: 9_050, paidInFull: true }),
      201,
    );
    expect(await getReceipt(t, receipt.id)).toMatchObject({
      openCents: 0,
      exchangeRate: '1.104972',
      exchangeRateSource: 'payment',
    });
    const allocations = await t.inA((ctx) => listAllocationsFor(ctx, { receiptId: receipt.id }));
    expect(allocations.map((item) => item.kind)).toEqual(['payment']);
  });

  it('R-BEL-05: a receipt in EUR stays capped; "paid in full" is refused for it', async () => {
    const receipt = await finalizedReceipt(t, { items: [{ amountCents: 9_200 }] });
    const line = await createLine(t, { amountCents: -9_347 });
    const response = await allocateOn(line.id, {
      id: receipt.id,
      amountCents: 9_347,
      paidInFull: true,
    });
    expect(response.status).toBe(400);
    expect((await getReceipt(t, receipt.id)).openCents).toBe(9_200);
  });
});
