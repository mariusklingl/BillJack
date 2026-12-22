// A cancelled receipt whose payment BillJack made itself on "Barkasse" / "Privat bezahlt" (review
// 6.2 F2, R-BEL-03, R-BEL-06): the movement is reversed by a counter-movement on the cancel day,
// both booked neutrally; the re-entered receipt books its payment once. Real PostgreSQL, invented
// data; the testbed's clock stands at 2027-03-05.
import { schema } from '@billjack/db';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as banking from '../banking/public.ts';
import { listAllocationsFor, listRecognizedParts, lockYear } from './public.ts';
import { bookReceiptPayment, reverseSystemPaymentOfCancelled } from './receipt-payment.ts';
import {
  eventsOf,
  finalizedReceipt,
  getReceipt,
  getTransaction,
  readJson,
  setUpCompany,
  startAllocationBed,
  systemAccountId,
  type AllocationBed,
} from './testing.ts';

let t: AllocationBed;

beforeAll(async () => {
  t = await startAllocationBed();
  await setUpCompany(t, t.bed.workspaces.a);
  const cash = await systemAccountId(t, 'cash');
  await t.inA((ctx) =>
    banking.createManualTransaction(ctx, {
      accountId: cash,
      bookingDate: '2027-01-02',
      direction: 'in',
      amountCents: 20_000,
      counterpartyName: null,
      reference: 'Bareinlage',
      // R-GOBD-08: the testbed's clock stands in March 2027 – this entry is dated back.
      lateReason: 'Einlage nachgetragen',
    }),
  );
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

const sumOfAccount = async (key: 'cash' | 'private'): Promise<number> => {
  const accountId = await systemAccountId(t, key);
  const [row] = await t.inA((ctx) =>
    ctx.db
      .select({ sum: sql<string>`coalesce(sum(${schema.transactions.amountCents}), 0)::text` })
      .from(schema.transactions)
      .where(
        and(
          eq(schema.transactions.workspaceId, ctx.workspaceId),
          eq(schema.transactions.accountId, accountId),
        ),
      ),
  );
  return Number(row?.sum ?? '0');
};

/** Releases the automatic payment and cancels the receipt, as a person would. */
async function releaseAndCancel(receiptId: string): Promise<string> {
  const [payment] = await t.inA((ctx) => listAllocationsFor(ctx, { receiptId }));
  if (!payment?.transactionId) throw new Error('no automatic payment');
  await readJson(
    await t.call('POST', `/allocations/${payment.id}/reverse`, {
      session: t.sessions.owner,
      body: { reason: 'Beleg falsch erfasst' },
    }),
    201,
  );
  await t.inA((ctx) =>
    ctx.db
      .update(schema.receipts)
      .set({ status: 'cancelled', cancelledAt: ctx.clock.now(), cancelReason: 'Tippfehler' })
      .where(eq(schema.receipts.id, receiptId)),
  );
  return payment.transactionId;
}

describe('cancelling a receipt paid in cash (R-BEL-03, R-BEL-06)', () => {
  it('R-BEL-03: 50 € cash purchase, cancelled and entered again → cash −50 €, EÜR 50 €', async () => {
    const before = await sumOfAccount('cash');
    const first = await finalizedReceipt(t, {
      paymentMethod: 'cash',
      paidOn: '2027-03-04',
      items: [{ amountCents: 5_000 }],
    });
    await t.inA((ctx) => bookReceiptPayment(ctx, first.id));
    const lineId = await releaseAndCancel(first.id);

    await t.inA((ctx) => reverseSystemPaymentOfCancelled(ctx, first.id));

    // The first movement is booked neutrally against a counter-movement on the cancel day.
    expect(await getTransaction(t, lineId)).toMatchObject({ state: 'allocated', openCents: 0 });
    const cash = await systemAccountId(t, 'cash');
    const cashLines = await t.inA((ctx) => banking.listOpenTransactions(ctx, { accountId: cash }));
    expect(cashLines.filter((line) => line.reference === first.number)).toEqual([]);
    expect(before - (await sumOfAccount('cash'))).toBe(0);

    const second = await finalizedReceipt(t, {
      paymentMethod: 'cash',
      paidOn: '2027-03-04',
      items: [{ amountCents: 5_000 }],
    });
    await t.inA((ctx) => bookReceiptPayment(ctx, second.id));
    expect((await getReceipt(t, second.id)).openCents).toBe(0);
    expect(before - (await sumOfAccount('cash'))).toBe(5_000);

    const parts = await t.inA((ctx) =>
      listRecognizedParts(ctx, { from: '2027-03-01', to: '2027-03-31' }),
    );
    const ofThese = parts.filter(
      (part) => part.receiptId === first.id || part.receiptId === second.id,
    );
    expect(ofThese.reduce((sum, part) => sum + part.amountCents, 0)).toBe(-5_000);
    // Running the handler again changes nothing.
    await t.inA((ctx) => reverseSystemPaymentOfCancelled(ctx, first.id));
    expect(before - (await sumOfAccount('cash'))).toBe(5_000);
  });

  it('R-BEL-06: "Privat bezahlt" is reversed the same way', async () => {
    const before = await sumOfAccount('private');
    const receipt = await finalizedReceipt(t, {
      paymentMethod: 'private',
      paidOn: '2027-03-03',
      items: [{ amountCents: 1_999 }],
    });
    await t.inA((ctx) => bookReceiptPayment(ctx, receipt.id));
    const lineId = await releaseAndCancel(receipt.id);
    await t.inA((ctx) => reverseSystemPaymentOfCancelled(ctx, receipt.id));
    expect(await getTransaction(t, lineId)).toMatchObject({ state: 'allocated' });
    expect(await sumOfAccount('private')).toBe(before);
  });

  it('R-ZUO-08: a movement in a locked year is left open and the skip is on record', async () => {
    // Money in the cash box in December 2026, so the purchase of that day passes the cash check.
    const cash = await systemAccountId(t, 'cash');
    await t.inA((ctx) =>
      banking.createManualTransaction(ctx, {
        accountId: cash,
        bookingDate: '2026-12-01',
        direction: 'in',
        amountCents: 5_000,
        counterpartyName: null,
        reference: 'Bareinlage Dezember',
        // R-GOBD-08: the testbed's clock stands in March 2027 – this entry is dated back.
        lateReason: 'Einlage nachgetragen',
      }),
    );
    const receipt = await finalizedReceipt(t, {
      receiptDate: '2026-12-20',
      paymentMethod: 'cash',
      paidOn: '2026-12-20',
      items: [{ amountCents: 1_000 }],
    });
    await t.inA((ctx) => bookReceiptPayment(ctx, receipt.id));
    const lineId = await releaseAndCancel(receipt.id);
    await t.inA((ctx) => lockYear(ctx, 2026));
    await t.inA((ctx) => reverseSystemPaymentOfCancelled(ctx, receipt.id));
    expect(await getTransaction(t, lineId)).toMatchObject({ state: 'open', openCents: 1_000 });
    const skipped = await eventsOf(t, receipt.id, 'allocation.receipt_payment_skipped');
    expect(skipped.map((event) => event.payload)).toEqual([
      { receiptId: receipt.id, reason: 'period_locked' },
    ]);
  });
});
