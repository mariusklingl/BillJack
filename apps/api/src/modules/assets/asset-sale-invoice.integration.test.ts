// A fixed asset sold with an invoice (R-EUR-03, R-KU-06, R-AFA-03): the disposal names the
// invoice, its payment lands on `euer.be.anlagenabgang` (line 19 "Veräußerung oder Entnahme von
// Anlagevermögen") instead of line 12, and it does not count to the total turnover of the
// small-business rule (UStAE 19.2 Abs. 4: turnover from
// fixed assets is not included). The income stays the same. Which line a position is, the
// domain tests show (`calculate.test.ts`). Real PostgreSQL; invented data only. The testbed's
// clock stands at 2027-03-05.
import type { Asset, Receipt } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { euerTotals, turnoverOfYears, yearEndSummary } from '../reports/public.ts';
import { assetRefundCount, saleInvoiceIds } from './euer-source.ts';
import {
  allocatedLine,
  categoryId,
  errorOf,
  expenseReceipt,
  finalizedInvoice,
  payReceipt,
  readJson,
  setUpSelling,
  startAssetsBed,
  type AssetsBed,
} from './testing.ts';

let t: AssetsBed;
let customer: string;

beforeAll(async () => {
  t = await startAssetsBed();
  customer = await setUpSelling(t);
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

/** A notebook of 14.07.2026, 1.500 €, linear over 36 months (invented), paid the same day. */
async function notebook(): Promise<{ asset: Asset; receipt: Receipt }> {
  const { receipt, itemId } = await expenseReceipt(t, {
    receiptDate: '2026-07-14',
    categoryKey: 'depreciation_movable',
    amountCents: 1500_00,
    statedTaxCents: 239_50,
  });
  await payReceipt(t, receipt, '2026-07-14');
  const asset = await readJson<Asset>(
    await t.call('POST', '', {
      session: t.sessions.owner,
      body: {
        receiptId: receipt.id,
        receiptItemId: itemId,
        name: 'Notebook 14 Zoll',
        acquiredOn: '2026-07-14',
        method: 'linear',
        usefulLifeMonths: 36,
        categoryId: await categoryId(t, 'depreciation_movable'),
        note: null,
      },
    }),
    201,
  );
  return { asset, receipt };
}

const sell = (asset: Asset, invoiceId: string, disposedOn: string, proceedsCents: number) =>
  t.call('POST', `/${asset.id}/dispose`, {
    session: t.sessions.owner,
    body: { kind: 'sale', disposedOn, proceedsCents, invoiceId, note: null },
  });

describe('R-EUR-03/R-KU-06: an asset sold with an invoice', () => {
  it('R-KU-06: the 400 € of the sale invoice leave the total turnover; they move to the line for disposals', async () => {
    const { asset } = await notebook();
    const invoice = await finalizedInvoice(t, customer, 400_00, '2027-02-10');
    await allocatedLine(t, {
      target: { type: 'invoice', id: invoice.id },
      amountCents: 400_00,
      bookingDate: '2027-02-15',
      kind: 'payment',
    });
    const turnoverBefore = await t.inA((ctx) => turnoverOfYears(ctx, 2027));
    const before = await t.inA((ctx) => euerTotals(ctx, { year: 2027 }));
    expect(turnoverBefore.currentCents).toBe(400_00);

    const disposed = await readJson<Asset>(await sell(asset, invoice.id, '2027-02-10', 400_00));
    expect(disposed.disposal).toMatchObject({ kind: 'sale', invoiceId: invoice.id });
    expect(await t.inA((ctx) => saleInvoiceIds(ctx))).toEqual(new Set([invoice.id]));

    const turnoverAfter = await t.inA((ctx) => turnoverOfYears(ctx, 2027));
    expect(turnoverAfter.currentCents).toBe(0);
    // The income from the invoice is the same; only its line differs.
    const after = await t.inA((ctx) => euerTotals(ctx, { year: 2027 }));
    expect(after.incomeCents).toBe(before.incomeCents);
  });

  it('R-AFA-03: an invoice is the sale invoice of one disposal only', async () => {
    const first = (await notebook()).asset;
    const second = (await notebook()).asset;
    const invoice = await finalizedInvoice(t, customer, 300_00, '2027-02-20');
    await readJson<Asset>(await sell(first, invoice.id, '2027-02-20', 300_00));
    expect(await errorOf(await sell(second, invoice.id, '2027-02-20', 300_00))).toEqual({
      status: 409,
      code: 'ASSET_SALE_INVOICE_INVALID',
      details: { reason: 'taken' },
    });
  });
});

describe('R-AFA-02: a refund on the receipt of an asset', () => {
  it('R-AFA-02: the year-end check names it as a hint – the acquisition cost stays as it is', async () => {
    const before = await t.inA((ctx) => assetRefundCount(ctx, 2027));
    const { receipt } = await notebook();
    // A discount of 150 € refunded on 10.02.2027.
    await allocatedLine(t, {
      target: { type: 'receipt', id: receipt.id },
      amountCents: 150_00,
      bookingDate: '2027-02-10',
      kind: 'refund',
    });
    expect(await t.inA((ctx) => assetRefundCount(ctx, 2027))).toBe(before + 1);
    expect(await t.inA((ctx) => assetRefundCount(ctx, 2026))).toBe(0);
    const summary = await t.inA((ctx) => yearEndSummary(ctx, 2027));
    expect(summary.openHints).toContain('asset_refunds');
  });
});
