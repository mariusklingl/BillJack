// The § 13b overview names cancelled receipts of a quarter instead of dropping them silently
// (R-KU-09): a quarter declared before the cancellation may need a correction.
// Real PostgreSQL; invented data only. Receipts are written as the receipts module writes them.
import { reverseChargeOverviewSchema } from '@billjack/contracts';
import { schema, uuidv7 } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { categoryId, readJson, startReportsBed, type ReportsBed } from './testing.ts';

let t: ReportsBed;

beforeAll(async () => {
  t = await startReportsBed();
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

/** A finalized § 13b receipt (software licence from abroad) with base and tax of a quarter. */
async function reverseChargeReceipt(input: {
  receiptDate: string;
  period: string;
  baseCents: number;
  taxCents: number;
}): Promise<string> {
  const category = await categoryId(t, 'software_subscriptions');
  const id = uuidv7();
  const fileId = uuidv7();
  await t.inA(async (ctx) => {
    await ctx.db.insert(schema.files).values({
      id: fileId,
      workspaceId: ctx.workspaceId,
      sha256: 'b'.repeat(64),
      sizeBytes: 1200,
      mime: 'application/pdf',
      storageKey: `test/${fileId}`,
      originalName: 'lizenz.pdf',
    });
    await ctx.db.insert(schema.receipts).values({
      id,
      workspaceId: ctx.workspaceId,
      direction: 'expense',
      number: 'INV-77',
      receiptDate: input.receiptDate,
      contactId: null,
      counterpartyName: 'Cloudwerk Ltd.',
      paymentMethod: 'bank',
      source: 'manual',
      reverseCharge: 'third_country',
    });
    await ctx.db.insert(schema.receiptItems).values({
      workspaceId: ctx.workspaceId,
      receiptId: id,
      position: 1,
      categoryId: category,
      amountCents: input.baseCents,
      privateSharePct: 0,
      privateCents: 0,
      details: {},
    });
    await ctx.db
      .update(schema.receipts)
      .set({
        status: 'open',
        finalizedAt: ctx.clock.now(),
        grossCents: input.baseCents,
        openCents: input.baseCents,
        fileId,
        fileSha256: 'b'.repeat(64),
        retainUntil: '2036-12-31',
        rcBaseCents: input.baseCents,
        rcTaxCents: input.taxCents,
        rcPeriod: input.period,
      })
      .where(eq(schema.receipts.id, id));
  });
  return id;
}

describe('R-KU-09: the § 13b overview and cancelled receipts', () => {
  it('R-KU-09: a cancelled receipt leaves the sums but is named in its quarter', async () => {
    await reverseChargeReceipt({
      receiptDate: '2026-04-14',
      period: '2026-Q2',
      baseCents: 200_00,
      taxCents: 38_00,
    });
    const cancelled = await reverseChargeReceipt({
      receiptDate: '2026-02-03',
      period: '2026-Q1',
      baseCents: 100_00,
      taxCents: 19_00,
    });
    await t.inA((ctx) =>
      ctx.db
        .update(schema.receipts)
        .set({
          status: 'cancelled',
          cancelledAt: ctx.clock.now(),
          cancelReason: 'Doppelt erfasst',
        })
        .where(eq(schema.receipts.id, cancelled)),
    );
    const overview = reverseChargeOverviewSchema.parse(
      await readJson(
        await t.call('GET', '/reverse-charge?year=2026', { session: t.sessions.readonly }),
      ),
    );
    expect(overview.taxCents).toBe(38_00);
    expect(overview.quarters).toEqual([
      {
        period: '2026-Q1',
        baseCents: 0,
        taxCents: 0,
        receiptCount: 0,
        cancelledCount: 1,
        cancelledTaxCents: 19_00,
        deadline: '2026-04-10',
      },
      {
        period: '2026-Q2',
        baseCents: 200_00,
        taxCents: 38_00,
        receiptCount: 1,
        cancelledCount: 0,
        cancelledTaxCents: 0,
        deadline: '2026-07-10',
      },
    ]);
  });
});
