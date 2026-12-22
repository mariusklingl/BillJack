// Allocating, releasing, writing off, direct booking, year locks, workspace isolation and the
// access matrix of every route. Real PostgreSQL; invented data only.
import {
  allocationExceedsDocumentDetailsSchema,
  allocationExceedsTransactionDetailsSchema,
  allocationListResponseSchema,
  allocationPeriodLockedDetailsSchema,
  allocationResultSchema,
  allocationSchema,
  allocationTargetDetailsSchema,
  allocationDiscountNotAllowedDetailsSchema,
  allocationWriteoffLimitDetailsSchema,
  periodLockListResponseSchema,
  type AllocationResult,
} from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as invoices from '../invoices/public.ts';
import { lockYear } from './public.ts';
import {
  auditOf,
  categoryId,
  createCustomer,
  createLine,
  errorOf,
  eventsOf,
  finalizedInvoice,
  getInvoice,
  getTransaction,
  readJson,
  setUpCompany,
  sqlStateOf,
  startAllocationBed,
  type AllocationBed,
} from './testing.ts';

let t: AllocationBed;
let customer: string;
let customerB: string;

beforeAll(async () => {
  t = await startAllocationBed();
  await setUpCompany(t, t.bed.workspaces.a);
  await setUpCompany(t, t.bed.workspaces.b);
  customer = await createCustomer(t, t.bed.workspaces.a);
  customerB = await createCustomer(t, t.bed.workspaces.b);
});

afterAll(async () => {
  await t.bed.close();
});

const allocate = (body: unknown, session = t.sessions.owner) =>
  t.call('POST', '/allocations', { session, body });

const result = async (response: Response, status = 201): Promise<AllocationResult> =>
  allocationResultSchema.parse(await readJson(response, status));

const pay = (transactionId: string, targets: { id: string; amountCents: number }[]) =>
  allocate({
    transactionId,
    targets: targets.map((target) => ({ type: 'invoice', ...target })),
  });

describe('allocating a bank line to invoices (ALC-03, ALC-04)', () => {
  it('R-ZUO-01 a payment settles the invoice and the line; event and audit entry', async () => {
    const invoice = await finalizedInvoice(t, customer, 25500);
    const line = await createLine(t, { amountCents: 25500, reference: invoice.number });

    const done = await result(await pay(line.id, [{ id: invoice.id, amountCents: 25500 }]));

    expect(done.allocations).toHaveLength(1);
    const [allocation] = done.allocations;
    expect(allocation).toMatchObject({
      transactionId: line.id,
      targetType: 'invoice',
      targetId: invoice.id,
      kind: 'payment',
      amountCents: 25500,
      recognizedOn: '2027-03-03',
      recognizedReason: null,
      source: 'manual',
      reversesAllocationId: null,
      reversedByAllocationId: null,
    });
    expect(done.transaction).toEqual({ id: line.id, openCents: 0, state: 'allocated' });
    expect((await getInvoice(t, invoice.id)).openCents).toBe(0);
    expect((await getInvoice(t, invoice.id)).status).toBe('paid');

    const id = allocation?.id ?? '';
    const events = await eventsOf(t, id, 'allocation.created');
    expect(events).toHaveLength(1);
    expect(events[0]?.payload).toMatchObject({ allocationId: id, amountCents: 25500 });
    const audit = await auditOf(t, 'allocation', id);
    expect(audit.map((entry) => entry.summary)).toEqual(['Zahlung einer Rechnung zugeordnet']);
  });

  it('R-ZUO-01 one line settles several invoices; each target is its own allocation', async () => {
    const first = await finalizedInvoice(t, customer, 3999);
    const second = await finalizedInvoice(t, customer, 3999);
    const line = await createLine(t, { amountCents: 7998 });

    const done = await result(
      await pay(line.id, [
        { id: first.id, amountCents: 3999 },
        { id: second.id, amountCents: 3999 },
      ]),
    );

    expect(done.allocations.map((a) => a.targetId).sort()).toEqual([first.id, second.id].sort());
    expect(done.transaction?.state).toBe('allocated');
    for (const allocation of done.allocations) {
      expect(await eventsOf(t, allocation.id, 'allocation.created')).toHaveLength(1);
    }
  });

  it('R-ZUO-01 a partial payment leaves both partly open', async () => {
    const invoice = await finalizedInvoice(t, customer, 10000);
    const line = await createLine(t, { amountCents: 6000 });

    const done = await result(await pay(line.id, [{ id: invoice.id, amountCents: 4000 }]));

    expect(done.transaction).toEqual({ id: line.id, openCents: 2000, state: 'partial' });
    const after = await getInvoice(t, invoice.id);
    expect(after.openCents).toBe(6000);
    expect(after.status).toBe('partially_paid');
  });

  it('R-ZUO-02 never more than the line: 409 with the open amount', async () => {
    const invoice = await finalizedInvoice(t, customer, 10000);
    const line = await createLine(t, { amountCents: 5000 });

    const response = await pay(line.id, [{ id: invoice.id, amountCents: 5001 }]);

    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_EXCEEDS_TRANSACTION');
    expect(allocationExceedsTransactionDetailsSchema.parse(error.details)).toEqual({
      openCents: 5000,
    });
    expect(error.details).toEqual({ openCents: 5000 });
  });

  it('R-ZUO-02 never more than the document: 409 with target and open amount', async () => {
    const invoice = await finalizedInvoice(t, customer, 2000);
    const line = await createLine(t, { amountCents: 5000 });

    const response = await pay(line.id, [{ id: invoice.id, amountCents: 2001 }]);

    expect(response.status).toBe(409);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_EXCEEDS_DOCUMENT');
    expect(allocationExceedsDocumentDetailsSchema.parse(error.details)).toEqual({
      targetId: invoice.id,
      openCents: 2000,
    });
    // Nothing was written: line and invoice are untouched.
    expect((await getTransaction(t, line.id)).openCents).toBe(5000);
    expect((await getInvoice(t, invoice.id)).openCents).toBe(2000);
  });

  it('R-ZUO-03 money out cannot pay an invoice: 422 with the target', async () => {
    const invoice = await finalizedInvoice(t, customer, 2000);
    const line = await createLine(t, { amountCents: -2000 });

    const response = await pay(line.id, [{ id: invoice.id, amountCents: 2000 }]);

    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_DIRECTION_MISMATCH');
    expect(allocationTargetDetailsSchema.parse(error.details)).toEqual({ targetId: invoice.id });
  });

  it('R-ZUO-02 a paid invoice and a settled line take nothing more', async () => {
    const invoice = await finalizedInvoice(t, customer, 2000);
    const line = await createLine(t, { amountCents: 2000 });
    await result(await pay(line.id, [{ id: invoice.id, amountCents: 2000 }]));

    const other = await createLine(t, { amountCents: 2000 });
    const notOpen = await pay(other.id, [{ id: invoice.id, amountCents: 1 }]);
    expect(notOpen.status).toBe(409);
    const error = await errorOf(notOpen);
    expect(error.code).toBe('ALLOCATION_TARGET_NOT_OPEN');
    expect(error.details).toEqual({ targetId: invoice.id });

    const fresh = await finalizedInvoice(t, customer, 2000);
    const settled = await pay(line.id, [{ id: fresh.id, amountCents: 1 }]);
    expect(settled.status).toBe(409);
    expect((await errorOf(settled)).code).toBe('ALLOCATION_TRANSACTION_NOT_OPEN');
  });

  it('R-KOR-05 a refund to the customer settles what a cancellation owes', async () => {
    const invoice = await finalizedInvoice(t, customer, 3000);
    const incoming = await createLine(t, { amountCents: 3000 });
    await result(await pay(incoming.id, [{ id: invoice.id, amountCents: 3000 }]));
    const cancellation = await t.inA((ctx) =>
      invoices.cancelInvoice(ctx, t.deps, { invoiceId: invoice.id, reason: 'Doppelt berechnet' }),
    );
    expect(cancellation.openCents).toBe(-3000);

    // Incoming money cannot settle a refund.
    const wrong = await pay(incoming.id, [{ id: cancellation.id, amountCents: 1 }]);
    expect([409, 422]).toContain(wrong.status);

    const outgoing = await createLine(t, { amountCents: -3000 });
    const done = await result(await pay(outgoing.id, [{ id: cancellation.id, amountCents: 3000 }]));
    expect(done.allocations[0]).toMatchObject({ kind: 'refund', amountCents: -3000 });
    expect((await getInvoice(t, cancellation.id)).openCents).toBe(0);

    // Released, the refund is owed again.
    await result(
      await t.call('POST', `/allocations/${done.allocations[0]?.id ?? ''}/reverse`, {
        session: t.sessions.owner,
        body: {},
      }),
    );
    expect((await getInvoice(t, cancellation.id)).openCents).toBe(-3000);
  });
});

describe('releasing an allocation (R-ZUO-06)', () => {
  const reverse = (id: string, session = t.sessions.owner, body: unknown = {}) =>
    t.call('POST', `/allocations/${id}/reverse`, { session, body });

  it('R-ZUO-06 the counter-entry restores every open amount exactly', async () => {
    const first = await finalizedInvoice(t, customer, 4000);
    const second = await finalizedInvoice(t, customer, 7000);
    const line = await createLine(t, { amountCents: 9000 });
    const done = await result(
      await pay(line.id, [
        { id: first.id, amountCents: 4000 },
        { id: second.id, amountCents: 5000 },
      ]),
    );

    for (const allocation of done.allocations) {
      const released = await result(
        await reverse(allocation.id, t.sessions.member, { reason: 'Falsch zugeordnet' }),
      );
      expect(released.allocations).toHaveLength(2);
      const [original, counter] = released.allocations;
      expect(original?.reversedByAllocationId).toBe(counter?.id);
      expect(counter).toMatchObject({
        reversesAllocationId: allocation.id,
        amountCents: -allocation.amountCents,
        kind: 'payment',
        note: 'Falsch zugeordnet',
      });
      expect(await eventsOf(t, allocation.id, 'allocation.reversed')).toHaveLength(1);
      expect((await auditOf(t, 'allocation', allocation.id)).map((e) => e.summary)).toContain(
        'Zuordnung gelöst',
      );
    }

    expect(await getTransaction(t, line.id)).toMatchObject({ openCents: 9000, state: 'open' });
    expect(await getInvoice(t, first.id)).toMatchObject({ openCents: 4000, status: 'open' });
    expect(await getInvoice(t, second.id)).toMatchObject({ openCents: 7000, status: 'open' });

    const list = allocationListResponseSchema.parse(
      await readJson(
        await t.call('GET', `/allocations?transactionId=${line.id}`, { session: t.sessions.owner }),
        200,
      ),
    );
    expect(list.items).toHaveLength(4);
    expect(list.items.reduce((sum, item) => sum + item.amountCents, 0)).toBe(0);
  });

  it('R-ZUO-06 releasing twice or releasing a counter-entry is refused', async () => {
    const invoice = await finalizedInvoice(t, customer, 1500);
    const line = await createLine(t, { amountCents: 1500 });
    const done = await result(await pay(line.id, [{ id: invoice.id, amountCents: 1500 }]));
    const id = done.allocations[0]?.id ?? '';
    const released = await result(await reverse(id));

    const again = await reverse(id);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe('ALLOCATION_ALREADY_REVERSED');

    const counter = await reverse(released.allocations[1]?.id ?? '');
    expect(counter.status).toBe(409);
    expect((await errorOf(counter)).code).toBe('ALLOCATION_IS_REVERSAL');
  });

  it('R-ZUO-06 five releases of the same allocation at once: exactly one wins', async () => {
    const invoice = await finalizedInvoice(t, customer, 1200);
    const line = await createLine(t, { amountCents: 1200 });
    const done = await result(await pay(line.id, [{ id: invoice.id, amountCents: 1200 }]));
    const id = done.allocations[0]?.id ?? '';

    const responses = await Promise.all(Array.from({ length: 5 }, () => reverse(id)));

    const statuses = responses.map((response) => response.status).sort();
    expect(statuses).toEqual([201, 409, 409, 409, 409]);
    expect((await getTransaction(t, line.id)).openCents).toBe(1200);
    expect((await getInvoice(t, invoice.id)).openCents).toBe(1200);
  });

  it('R-ZUO-06 the database refuses UPDATE and DELETE of an allocation', async () => {
    const invoice = await finalizedInvoice(t, customer, 1100);
    const line = await createLine(t, { amountCents: 1100 });
    const done = await result(await pay(line.id, [{ id: invoice.id, amountCents: 1100 }]));
    const id = done.allocations[0]?.id ?? '';

    const update = await t
      .inA((ctx) =>
        ctx.db
          .update(schema.allocations)
          .set({ amountCents: 1 })
          .where(eq(schema.allocations.id, id)),
      )
      .catch((error: unknown) => error);
    expect(['42501', 'BJ001']).toContain(sqlStateOf(update));
    const remove = await t
      .inA((ctx) => ctx.db.delete(schema.allocations).where(eq(schema.allocations.id, id)))
      .catch((error: unknown) => error);
    expect(['42501', 'BJ001']).toContain(sqlStateOf(remove));
  });
});

describe('twenty allocations of one line at the same time (R-ZUO-02)', () => {
  it('R-ZUO-02 the sum never exceeds the line and nothing deadlocks', async () => {
    const line = await createLine(t, { amountCents: 10000 });
    const targets = [];
    for (let index = 0; index < 20; index += 1) {
      targets.push(await finalizedInvoice(t, customer, 1000));
    }

    const responses = await Promise.all(
      targets.map((invoice) => pay(line.id, [{ id: invoice.id, amountCents: 1000 }])),
    );

    const statuses = responses.map((response) => response.status);
    expect(statuses.filter((status) => status === 201)).toHaveLength(10);
    for (const response of responses.filter((r) => r.status !== 201)) {
      expect(response.status).toBe(409);
      expect(['ALLOCATION_EXCEEDS_TRANSACTION', 'ALLOCATION_TRANSACTION_NOT_OPEN']).toContain(
        (await errorOf(response)).code,
      );
    }
    expect(await getTransaction(t, line.id)).toMatchObject({ openCents: 0, state: 'allocated' });
    const list = allocationListResponseSchema.parse(
      await readJson(
        await t.call('GET', `/allocations?transactionId=${line.id}`, { session: t.sessions.owner }),
        200,
      ),
    );
    expect(list.items.reduce((sum, item) => sum + item.amountCents, 0)).toBe(10000);
    let paid = 0;
    for (const invoice of targets) paid += 1000 - (await getInvoice(t, invoice.id)).openCents;
    expect(paid).toBe(10000);
  });
});

describe('closing a rest without money (R-ZUO-04, R-ZUO-09)', () => {
  const close = (body: unknown, session = t.sessions.owner) =>
    t.call('POST', '/allocations/close', { session, body });

  it('R-ZUO-04 a rest of 9 cents is written off; the invoice is paid', async () => {
    const invoice = await finalizedInvoice(t, customer, 3999);
    const line = await createLine(t, { amountCents: 3990 });
    await result(await pay(line.id, [{ id: invoice.id, amountCents: 3990 }]));

    const done = await result(
      await close({
        target: { type: 'invoice', id: invoice.id },
        kind: 'writeoff',
        reason: 'Bankgebühr des Kunden',
      }),
    );

    expect(done.transaction).toBeNull();
    expect(done.allocations[0]).toMatchObject({
      kind: 'writeoff',
      amountCents: 9,
      transactionId: null,
      note: 'Bankgebühr des Kunden',
      recognizedOn: '2027-03-05',
    });
    expect(await getInvoice(t, invoice.id)).toMatchObject({ openCents: 0, status: 'paid' });
  });

  it('R-ZUO-04 a rest above the limit cannot be written off: 422 with limit and rest', async () => {
    const invoice = await finalizedInvoice(t, customer, 3999);

    const response = await close({
      target: { type: 'invoice', id: invoice.id },
      kind: 'writeoff',
      reason: 'zu viel',
    });

    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_WRITEOFF_LIMIT');
    expect(allocationWriteoffLimitDetailsSchema.parse(error.details)).toEqual({
      limitCents: 100,
      restCents: 3999,
    });
  });

  it('R-ZUO-09 a discount closes an invoice; releasing it reopens the rest', async () => {
    const invoice = await finalizedInvoice(t, customer, 10000);
    const line = await createLine(t, { amountCents: 9800 });
    await result(await pay(line.id, [{ id: invoice.id, amountCents: 9800 }]));

    const done = await result(
      await close({
        target: { type: 'invoice', id: invoice.id },
        kind: 'discount',
        reason: '2 % Skonto',
      }),
    );
    expect(done.allocations[0]).toMatchObject({ kind: 'discount', amountCents: 200 });
    expect((await getInvoice(t, invoice.id)).openCents).toBe(0);

    await result(
      await t.call('POST', `/allocations/${done.allocations[0]?.id ?? ''}/reverse`, {
        session: t.sessions.owner,
        body: {},
      }),
    );
    expect((await getInvoice(t, invoice.id)).openCents).toBe(200);
  });

  it('R-ZUO-09 a discount without any payment is refused: 1.000 € unpaid stays open', async () => {
    const invoice = await finalizedInvoice(t, customer, 100_000);
    const response = await close({
      target: { type: 'invoice', id: invoice.id },
      kind: 'discount',
      reason: 'Skonto',
    });
    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_DISCOUNT_NOT_ALLOWED');
    expect(allocationDiscountNotAllowedDetailsSchema.parse(error.details)).toEqual({
      reason: 'no_payment',
      limitCents: 10_000,
      restCents: 100_000,
    });
    expect((await getInvoice(t, invoice.id)).openCents).toBe(100_000);
  });

  it('R-ZUO-09 a discount is at most 10 % of the gross: 10 % closes, one cent more is refused', async () => {
    const atLimit = await finalizedInvoice(t, customer, 10_000);
    const line = await createLine(t, { amountCents: 9_000 });
    await result(await pay(line.id, [{ id: atLimit.id, amountCents: 9_000 }]));
    const done = await result(
      await close({
        target: { type: 'invoice', id: atLimit.id },
        kind: 'discount',
        reason: 'Skonto',
      }),
    );
    expect(done.allocations[0]).toMatchObject({ kind: 'discount', amountCents: 1_000 });

    const above = await finalizedInvoice(t, customer, 10_000);
    const smaller = await createLine(t, { amountCents: 8_999 });
    await result(await pay(smaller.id, [{ id: above.id, amountCents: 8_999 }]));
    const response = await close({
      target: { type: 'invoice', id: above.id },
      kind: 'discount',
      reason: 'Skonto',
    });
    expect(response.status).toBe(422);
    expect(
      allocationDiscountNotAllowedDetailsSchema.parse((await errorOf(response)).details),
    ).toEqual({ reason: 'above_limit', limitCents: 1_000, restCents: 1_001 });
  });

  it('R-ZUO-09 a released payment does not count: the discount is refused again', async () => {
    const invoice = await finalizedInvoice(t, customer, 10_000);
    const line = await createLine(t, { amountCents: 9_800 });
    const paid = await result(await pay(line.id, [{ id: invoice.id, amountCents: 9_800 }]));
    await result(
      await t.call('POST', `/allocations/${paid.allocations[0]?.id ?? ''}/reverse`, {
        session: t.sessions.owner,
        body: {},
      }),
    );
    const response = await close({
      target: { type: 'invoice', id: invoice.id },
      kind: 'discount',
      reason: 'Skonto',
    });
    expect(response.status).toBe(422);
    expect((await errorOf(response)).details).toMatchObject({ reason: 'no_payment' });
  });

  it('R-ZUO-04 a write-off needs a reason (400)', async () => {
    const invoice = await finalizedInvoice(t, customer, 50);
    const response = await close({ target: { type: 'invoice', id: invoice.id }, kind: 'writeoff' });
    expect(response.status).toBe(400);
  });
});

describe('direct booking on a category (R-ZUO-05)', () => {
  const direct = (body: unknown, session = t.sessions.owner) =>
    t.call('POST', '/allocations/direct', { session, body });

  it('R-ZUO-05 a category that allows it takes the line', async () => {
    const category = await categoryId(t, 'other_income');
    const line = await createLine(t, { amountCents: 1234 });

    const done = await result(await direct({ transactionId: line.id, categoryId: category }));

    expect(done.allocations[0]).toMatchObject({
      targetType: 'category',
      targetId: category,
      kind: 'direct',
      amountCents: 1234,
    });
    expect(done.transaction?.state).toBe('allocated');
  });

  it('R-ZUO-05 a category without direct booking refuses: 422', async () => {
    const category = await categoryId(t, 'invoice_revenue');
    const line = await createLine(t, { amountCents: 1234 });

    const response = await direct({ transactionId: line.id, categoryId: category });

    expect(response.status).toBe(422);
    expect((await errorOf(response)).code).toBe('ALLOCATION_DIRECT_NOT_ALLOWED');
  });

  it('R-ZUO-03 a private deposit needs money in', async () => {
    const category = await categoryId(t, 'private_deposit');
    const line = await createLine(t, { amountCents: -500 });

    const response = await direct({ transactionId: line.id, categoryId: category });

    expect(response.status).toBe(422);
    const error = await errorOf(response);
    expect(error.code).toBe('ALLOCATION_DIRECTION_MISMATCH');
    expect(error.details).toEqual({ targetId: category });
  });

  it('R-ZUO-07 another day than the booking day needs a reason', async () => {
    const category = await categoryId(t, 'other_income');
    const line = await createLine(t, { amountCents: 800 });

    const missing = await direct({
      transactionId: line.id,
      categoryId: category,
      recognizedOn: '2027-02-28',
    });
    expect(missing.status).toBe(400);

    const done = await result(
      await direct({
        transactionId: line.id,
        categoryId: category,
        recognizedOn: '2027-02-28',
        recognizedReason: 'Zufluss laut Kontoauszug am Vortag',
      }),
    );
    expect(done.allocations[0]).toMatchObject({
      recognizedOn: '2027-02-28',
      recognizedReason: 'Zufluss laut Kontoauszug am Vortag',
    });
  });
});

describe('a locked year (R-ZUO-08)', () => {
  it('R-ZUO-08 nothing goes into a locked year – neither through the API nor by INSERT', async () => {
    const category = await categoryId(t, 'other_income');
    const before = await createLine(t, { amountCents: 700, bookingDate: '2026-12-20' });
    const booked = await result(
      await t.call('POST', '/allocations/direct', {
        session: t.sessions.owner,
        body: { transactionId: before.id, categoryId: category, amountCents: 300 },
      }),
    );

    await t.inA((ctx) => lockYear(ctx, 2026));
    await t.inA((ctx) => lockYear(ctx, 2026)); // a second call changes nothing

    const refused = await t.call('POST', '/allocations/direct', {
      session: t.sessions.owner,
      body: { transactionId: before.id, categoryId: category },
    });
    expect(refused.status).toBe(409);
    const error = await errorOf(refused);
    expect(error.code).toBe('ALLOCATION_PERIOD_LOCKED');
    expect(allocationPeriodLockedDetailsSchema.parse(error.details)).toEqual({ taxYear: 2026 });

    const release = await t.call(
      'POST',
      `/allocations/${booked.allocations[0]?.id ?? ''}/reverse`,
      {
        session: t.sessions.owner,
        body: {},
      },
    );
    expect(release.status).toBe(409);
    expect((await errorOf(release)).code).toBe('ALLOCATION_PERIOD_LOCKED');

    // The database refuses on its own, too.
    const line = await getTransaction(t, before.id);
    const insert = await t
      .inA((ctx) =>
        ctx.db.insert(schema.allocations).values({
          workspaceId: ctx.workspaceId,
          transactionId: line.id,
          accountId: line.accountId,
          targetType: 'category',
          categoryId: category,
          amountCents: 100,
          kind: 'direct',
          recognizedOn: '2026-12-20',
        }),
      )
      .catch((error: unknown) => error);
    expect(sqlStateOf(insert)).toBe('BJ001');

    const locks = periodLockListResponseSchema.parse(
      await readJson(await t.call('GET', '/period-locks', { session: t.sessions.readonly }), 200),
    );
    expect(locks.items.map((lock) => lock.taxYear)).toEqual([2026]);
    expect(await eventsOf(t, t.bed.workspaces.a.id, 'allocation.year_locked')).toHaveLength(1);
  });
});

describe('workspaces never mix', () => {
  it('a line or a document of another workspace is not found (404), also mixed', async () => {
    const lineB = await createLine(t, { amountCents: 1000 }, t.bed.workspaces.b);
    const invoiceB = await finalizedInvoice(t, customerB, 1000, t.bed.workspaces.b);
    const invoiceA = await finalizedInvoice(t, customer, 1000);
    const lineA = await createLine(t, { amountCents: 1000 });

    const foreignLine = await pay(lineB.id, [{ id: invoiceA.id, amountCents: 1000 }]);
    expect(foreignLine.status).toBe(404);
    const foreignTarget = await pay(lineA.id, [{ id: invoiceB.id, amountCents: 1000 }]);
    expect(foreignTarget.status).toBe(404);
    expect((await getTransaction(t, lineA.id)).openCents).toBe(1000);
    expect((await getInvoice(t, invoiceB.id, t.bed.workspaces.b)).openCents).toBe(1000);

    const done = await result(await pay(lineA.id, [{ id: invoiceA.id, amountCents: 1000 }]));
    const id = done.allocations[0]?.id ?? '';
    for (const [method, path, body] of [
      ['GET', `/allocations/${id}`, undefined],
      ['POST', `/allocations/${id}/reverse`, {}],
      ['GET', `/allocations?transactionId=${lineA.id}`, undefined],
      ['GET', `/allocations?invoiceId=${invoiceA.id}`, undefined],
      ['GET', `/allocations/${id}/rule-draft`, undefined],
    ] as const) {
      const response = await t.call(method, path, { session: t.sessions.ownerB, body });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });
});

describe('every route: session, role, validation', () => {
  const someId = uuidv7();
  const routes: { method: string; path: string; write: boolean; invalid?: unknown }[] = [
    { method: 'GET', path: `/allocations?transactionId=${someId}`, write: false },
    { method: 'GET', path: `/allocations/${someId}`, write: false },
    { method: 'GET', path: `/allocations/${someId}/rule-draft`, write: false },
    { method: 'POST', path: '/allocations', write: true, invalid: { targets: [] } },
    { method: 'POST', path: '/allocations/direct', write: true, invalid: { categoryId: 1 } },
    { method: 'POST', path: '/allocations/close', write: true, invalid: { kind: 'gift' } },
    { method: 'POST', path: `/allocations/${someId}/reverse`, write: true, invalid: { reason: 5 } },
    { method: 'GET', path: `/transactions/${someId}/suggestions`, write: false },
    { method: 'GET', path: `/candidates?transactionId=${someId}`, write: false },
    { method: 'POST', path: '/suggestions/refresh', write: true, invalid: { transactionIds: [] } },
    { method: 'POST', path: '/suggestions/confirm', write: true, invalid: { suggestionIds: [] } },
    { method: 'POST', path: `/suggestions/${someId}/reject`, write: true },
    { method: 'GET', path: '/rules', write: false },
    { method: 'POST', path: '/rules', write: true, invalid: { name: '' } },
    { method: 'GET', path: `/rules/${someId}`, write: false },
    { method: 'PUT', path: `/rules/${someId}`, write: true, invalid: { name: '' } },
    { method: 'DELETE', path: `/rules/${someId}`, write: true },
    { method: 'GET', path: '/worklists/transactions', write: false },
    { method: 'GET', path: '/worklists/receipts', write: false },
    { method: 'GET', path: '/period-locks', write: false },
  ];

  it.each(routes)('$method $path: 401 without a session', async ({ method, path }) => {
    const response = await t.call(method, path, { session: null, body: {} });
    expect(response.status).toBe(401);
  });

  it.each(routes.filter((route) => route.write))(
    '$method $path: 403 for a read-only member',
    async ({ method, path }) => {
      const response = await t.call(method, path, { session: t.sessions.readonly, body: {} });
      expect(response.status).toBe(403);
    },
  );

  it.each(routes.filter((route) => route.invalid !== undefined))(
    '$method $path: 400 for invalid input',
    async ({ method, path, invalid }) => {
      const response = await t.call(method, path, { session: t.sessions.member, body: invalid });
      expect(response.status).toBe(400);
      expect((await errorOf(response)).code).toBe('VALIDATION_FAILED');
    },
  );

  it('400 for an ID that is not one, and for a list query naming two owners', async () => {
    const badId = await t.call('GET', '/allocations/not-an-id', { session: t.sessions.owner });
    expect(badId.status).toBe(400);
    const twoOwners = await t.call(
      'GET',
      `/allocations?transactionId=${someId}&invoiceId=${someId}`,
      { session: t.sessions.owner },
    );
    expect(twoOwners.status).toBe(400);
  });

  it('404 for unknown records on reading and writing routes', async () => {
    for (const [method, path, body] of [
      ['GET', `/allocations/${someId}`, undefined],
      ['GET', `/allocations?receiptId=${someId}`, undefined],
      ['POST', `/allocations/${someId}/reverse`, {}],
      ['GET', `/transactions/${someId}/suggestions`, undefined],
      ['GET', `/candidates?transactionId=${someId}`, undefined],
      ['POST', `/suggestions/${someId}/reject`, {}],
      ['GET', `/rules/${someId}`, undefined],
      ['DELETE', `/rules/${someId}`, undefined],
      [
        'POST',
        '/allocations',
        { transactionId: someId, targets: [{ type: 'invoice', id: someId, amountCents: 1 }] },
      ],
    ] as const) {
      const response = await t.call(method, path, { session: t.sessions.owner, body });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
  });

  it('a single allocation reads with its release', async () => {
    const invoice = await finalizedInvoice(t, customer, 900);
    const line = await createLine(t, { amountCents: 900 });
    const done = await result(await pay(line.id, [{ id: invoice.id, amountCents: 900 }]));
    const id = done.allocations[0]?.id ?? '';
    const released = await result(
      await t.call('POST', `/allocations/${id}/reverse`, { session: t.sessions.owner, body: {} }),
    );
    const read = allocationSchema.parse(
      await readJson(
        await t.call('GET', `/allocations/${id}`, { session: t.sessions.readonly }),
        200,
      ),
    );
    expect(read.reversedByAllocationId).toBe(released.allocations[1]?.id);
  });
});
