// What allocation puts on the worklist "Zu erledigen" (PLT-05, DSH-06): bank lines without an
// allocation and receipts without a payment. Real PostgreSQL, invented data; the testbed's clock
// stands at 2027-03-05.
import { workItemSchema } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  ignoredIncomeWorkItems,
  unallocatedTransactionItems,
  unpaidReceiptItems,
} from './work-items.ts';
import {
  createLine,
  finalizedReceipt,
  setUpCompany,
  startAllocationBed,
  type AllocationBed,
} from './testing.ts';

let t: AllocationBed;

beforeAll(async () => {
  t = await startAllocationBed();
  await setUpCompany(t, t.bed.workspaces.a);
}, 180_000);

afterAll(async () => {
  await t?.bed.close();
});

describe('allocation.transactions', () => {
  it('has no entry while every bank line is allocated or there is none', async () => {
    expect(await t.inA((ctx) => unallocatedTransactionItems.load(ctx))).toEqual([]);
  });

  it('PLT-05/R-GOBD-07: one entry with the count and the oldest booking day, info on day 10', async () => {
    await createLine(t, { amountCents: 120_00, bookingDate: '2027-03-01' });
    // 2027-02-23 is 10 days before the clock (2027-03-05): not yet a warning.
    await createLine(t, { amountCents: -35_00, bookingDate: '2027-02-23' });
    const items = await t.inA((ctx) => unallocatedTransactionItems.load(ctx));
    expect(items).toHaveLength(1);
    expect(workItemSchema.parse(items[0])).toMatchObject({
      key: 'allocation.transactions',
      kind: 'transactions_unallocated',
      severity: 'info',
      title: '2 Zahlungen sind noch keinem Beleg zugeordnet',
      detail: 'Älteste vom 23.02.2027',
      href: '/allocation',
      count: 2,
    });
  });

  it('R-GOBD-07: is a warning from day 11 after the booking', async () => {
    await createLine(t, { amountCents: 9_00, bookingDate: '2027-02-22' });
    const [item] = await t.inA((ctx) => unallocatedTransactionItems.load(ctx));
    expect(item).toMatchObject({ severity: 'warning', count: 3, detail: 'Älteste vom 22.02.2027' });
  });

  it('PLT-05: count and oldest line are counted, not taken from the list of 500', async () => {
    const accountId = (await createLine(t, { amountCents: 1_00, bookingDate: '2027-03-02' }))
      .accountId;
    // 520 more recent lines push the oldest one out of a list of the newest 500.
    await t.inA((ctx) =>
      ctx.db.insert(schema.transactions).values(
        Array.from({ length: 520 }, (_, index) => ({
          id: uuidv7(),
          workspaceId: ctx.workspaceId,
          accountId,
          importId: null,
          bookingDate: '2027-03-04',
          valueDate: null,
          counterpartyName: 'Muster Hosting GmbH',
          counterpartyIban: null,
          type: 'transfer' as const,
          reference: `Masse ${String(index)}`,
          amountCents: -(index + 1),
          originalAmountCents: null,
          originalCurrency: null,
          exchangeRate: null,
          openCents: index + 1,
          state: 'open' as const,
          searchText: '',
        })),
      ),
    );
    const [item] = await t.inA((ctx) => unallocatedTransactionItems.load(ctx));
    expect(item).toMatchObject({
      severity: 'warning',
      count: 524,
      title: '524 Zahlungen sind noch keinem Beleg zugeordnet',
      detail: 'Älteste vom 22.02.2027',
    });
  });

  it('keeps the workspaces apart', async () => {
    expect(await t.inA((ctx) => unallocatedTransactionItems.load(ctx), t.bed.workspaces.b)).toEqual(
      [],
    );
  });
});

describe('allocation.ignored_income (R-EUR-05)', () => {
  it('R-EUR-05: ignored money in stays on the list with count and sum; money out does not', async () => {
    expect(await t.inA((ctx) => ignoredIncomeWorkItems.load(ctx))).toEqual([]);
    const ignoreWith = async (amountCents: number, bookingDate: string) => {
      const line = await createLine(t, { amountCents, bookingDate });
      await t.inA((ctx) =>
        ctx.db
          .update(schema.transactions)
          .set({ state: 'ignored', ignoreReason: 'private' })
          .where(eq(schema.transactions.id, line.id)),
      );
    };
    await ignoreWith(300_00, '2027-01-15');
    await ignoreWith(150_50, '2027-02-01');
    await ignoreWith(-99_00, '2027-02-02');
    await ignoreWith(40_00, '2026-12-01');
    const items = await t.inA((ctx) => ignoredIncomeWorkItems.load(ctx));
    // formatMoney puts a no-break space before the euro sign.
    const plain = (text: string) => text.replaceAll('\u00a0', ' ');
    expect(
      items.map((item) => {
        const parsed = workItemSchema.parse(item);
        return { ...parsed, title: plain(parsed.title) };
      }),
    ).toEqual([
      expect.objectContaining({
        key: 'allocation.ignored_income:2027',
        kind: 'transactions_ignored_income',
        severity: 'info',
        title: '2027: 2 ignorierte Geldeingänge, Summe 450,50 €',
        count: 2,
      }),
      expect.objectContaining({
        key: 'allocation.ignored_income:2026',
        title: '2026: ein ignorierter Geldeingang, 40,00 €',
        count: 1,
      }),
    ]);
    expect(await t.inA((ctx) => ignoredIncomeWorkItems.load(ctx), t.bed.workspaces.b)).toEqual([]);
  });
});

describe('allocation.receipts', () => {
  it('has no entry without unpaid receipts', async () => {
    expect(await t.inA((ctx) => unpaidReceiptItems.load(ctx))).toEqual([]);
  });

  it('PLT-05: an unpaid receipt that is not due yet is info and shows what is open', async () => {
    await finalizedReceipt(t, { receiptDate: '2027-03-01', dueDate: '2027-03-30' });
    const [item] = await t.inA((ctx) => unpaidReceiptItems.load(ctx));
    expect(workItemSchema.parse(item)).toMatchObject({
      key: 'allocation.receipts',
      kind: 'receipts_unpaid',
      severity: 'info',
      title: 'Ein Beleg ist noch nicht bezahlt',
      href: '/allocation/lists',
      count: 1,
    });
    expect(item?.detail).toMatch(/^49,90\s€ offen$/u);
    expect(item?.dueDate).toBeUndefined();
  });

  it('PLT-05: an overdue receipt makes it a warning with its due date', async () => {
    await finalizedReceipt(t, {
      receiptDate: '2027-02-01',
      dueDate: '2027-02-15',
      items: [{ amountCents: 10_00 }],
    });
    const [item] = await t.inA((ctx) => unpaidReceiptItems.load(ctx));
    expect(item).toMatchObject({
      severity: 'warning',
      count: 2,
      dueDate: '2027-02-15',
      title: '2 Belege sind noch nicht bezahlt',
    });
    expect(item?.detail).toMatch(/^59,90\s€ offen, davon 1 überfällig$/u);
  });
});
