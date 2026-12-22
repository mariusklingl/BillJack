// A disposal says how the asset left (R-AFA-03): sold, taken into private property, scrapped.
// Taken into private property no money flows, yet the value is income of the line "Veräußerung
// oder Entnahme von Anlagevermögen" (R-AFA-03, "Erlös → euer.be.anlagenabgang"). Real PostgreSQL; invented data only. The testbed's clock
// stands at 2027-03-05.
import type { Asset } from '@billjack/contracts';
import { euerSchemaFor } from '@billjack/domain';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { euerTotals } from '../reports/public.ts';
import { assetsEuerSource, DISPOSAL_POSITION } from './euer-source.ts';
import {
  categoryId,
  errorOf,
  expenseReceipt,
  payReceipt,
  readJson,
  startAssetsBed,
  type AssetsBed,
} from './testing.ts';

let t: AssetsBed;

beforeAll(async () => {
  t = await startAssetsBed();
}, 120_000);

afterAll(async () => {
  await t?.bed.close();
});

/** A notebook of 14.07.2026, 1.500 €, linear over 36 months (invented). */
async function notebook(): Promise<Asset> {
  const { receipt, itemId } = await expenseReceipt(t, {
    receiptDate: '2026-07-14',
    categoryKey: 'depreciation_movable',
    amountCents: 1500_00,
    statedTaxCents: 239_50,
  });
  await payReceipt(t, receipt, '2026-07-14');
  return readJson<Asset>(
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
}

const dispose = (asset: Asset, body: Record<string, unknown>) =>
  t.call('POST', `/${asset.id}/dispose`, { session: t.sessions.owner, body });

/** The line of a position in the schema of a year. */
const lineOf = (year: number, positionKey: string) =>
  euerSchemaFor(year).schema.lines.find((entry) => entry.positionKey === positionKey)?.lineNo;

/** What the assets put on `euer.be.anlagenabgang` in a year without money flow. */
const onDisposalLine = async (year: number) =>
  (
    await t.inA((ctx) =>
      assetsEuerSource.bookings(ctx, {
        from: `${String(year)}-01-01`,
        to: `${String(year)}-12-31`,
      }),
    )
  )
    .filter((booking) => booking.positionKey === DISPOSAL_POSITION)
    .reduce((sum, booking) => sum + booking.amountCents, 0);

describe('R-AFA-03: the kind of a disposal', () => {
  it('R-AFA-03: taken into private property, the value of 300 € is income of 2027 in line 19', async () => {
    const asset = await notebook();
    const before = await t.inA((ctx) => euerTotals(ctx, { year: 2027 }));
    expect(lineOf(2027, DISPOSAL_POSITION)).toBe(19);
    const line19 = await onDisposalLine(2027);
    const disposed = await readJson<Asset>(
      await dispose(asset, {
        kind: 'withdrawal',
        disposedOn: '2027-03-01',
        proceedsCents: 300_00,
        note: null,
      }),
    );
    expect(disposed.disposal).toMatchObject({
      kind: 'withdrawal',
      proceedsCents: 300_00,
      invoiceId: null,
    });
    const after = await t.inA((ctx) => euerTotals(ctx, { year: 2027 }));
    expect(after.incomeCents - before.incomeCents).toBe(300_00);
    expect((await onDisposalLine(2027)) - line19).toBe(300_00);
    // Depreciation of 2027 up to March plus the residual book value: 1.500 € less the 250 € of
    // 2026 – the expense side is unchanged by the withdrawal.
    expect(after.expenseCents - before.expenseCents).toBe(1250_00);
  });

  it('R-AFA-03: a withdrawal at 0 € needs the confirmation and a reason', async () => {
    const asset = await notebook();
    const bare = await errorOf(
      await dispose(asset, {
        kind: 'withdrawal',
        disposedOn: '2027-03-02',
        proceedsCents: 0,
        note: null,
      }),
    );
    expect(bare.status).toBe(400);
    expect(bare.code).toBe('VALIDATION_FAILED');
    const confirmed = await readJson<Asset>(
      await dispose(asset, {
        kind: 'withdrawal',
        disposedOn: '2027-03-02',
        proceedsCents: 0,
        zeroValueConfirmed: true,
        note: 'Gerät defekt, ohne Wert',
      }),
    );
    expect(confirmed.disposal?.kind).toBe('withdrawal');
  });

  it('R-AFA-03: scrapping brings in nothing; an invoice is only for a sale', async () => {
    const asset = await notebook();
    const scrap = await errorOf(
      await dispose(asset, {
        kind: 'scrapped',
        disposedOn: '2027-03-03',
        proceedsCents: 50_00,
        note: null,
      }),
    );
    expect(scrap.code).toBe('VALIDATION_FAILED');
    const invoice = await errorOf(
      await dispose(asset, {
        kind: 'withdrawal',
        disposedOn: '2027-03-03',
        proceedsCents: 100_00,
        invoiceId: '01890a5d-ac96-774b-bcce-b302099a8057',
        note: null,
      }),
    );
    expect(invoice.code).toBe('VALIDATION_FAILED');
    const sale = await errorOf(
      await dispose(asset, {
        kind: 'sale',
        disposedOn: '2027-03-03',
        proceedsCents: 100_00,
        invoiceId: '01890a5d-ac96-774b-bcce-b302099a8057',
        note: null,
      }),
    );
    expect(sale).toEqual({
      status: 409,
      code: 'ASSET_SALE_INVOICE_INVALID',
      details: { reason: 'not_found' },
    });
  });

  it('R-AFA-03: a sold asset without an invoice books no proceeds of its own – the money is allocated', async () => {
    const asset = await notebook();
    const before = await t.inA((ctx) => euerTotals(ctx, { year: 2027 }));
    await readJson<Asset>(
      await dispose(asset, {
        kind: 'sale',
        disposedOn: '2027-03-04',
        proceedsCents: 400_00,
        note: null,
      }),
    );
    const after = await t.inA((ctx) => euerTotals(ctx, { year: 2027 }));
    expect(after.incomeCents).toBe(before.incomeCents);
  });
});
