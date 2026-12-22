// The immediate write-off as a low-value asset is checked, not only proposed (R-BEL-08,
// R-AFA-01, § 6 Abs. 2 EStG): up to 800 € without VAT.
// Real PostgreSQL; invented data only. The testbed's clock stands at 2027-03-05.
import { assetLowValueLimitDetailsSchema, type Asset } from '@billjack/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

async function item(receiptDate: string, grossCents: number, statedTaxCents: number | null) {
  const { receipt, itemId } = await expenseReceipt(t, {
    receiptDate,
    categoryKey: 'depreciation_movable',
    amountCents: grossCents,
    statedTaxCents,
  });
  await payReceipt(t, receipt, receiptDate);
  return { receiptId: receipt.id, itemId };
}

async function create(
  ids: { receiptId: string; itemId: string },
  terms: { method: 'gwg' | 'linear'; lowValueConfirmed?: boolean },
) {
  return t.call('POST', '', {
    session: t.sessions.owner,
    body: {
      receiptId: ids.receiptId,
      receiptItemId: ids.itemId,
      name: 'Arbeitsplatzrechner',
      acquiredOn: '2026-08-03',
      method: terms.method,
      usefulLifeMonths: terms.method === 'gwg' ? null : 36,
      categoryId: await categoryId(
        t,
        terms.method === 'gwg' ? 'low_value_assets' : 'depreciation_movable',
      ),
      note: null,
      ...(terms.lowValueConfirmed === undefined
        ? {}
        : { lowValueConfirmed: terms.lowValueConfirmed }),
    },
  });
}

describe('R-BEL-08: the limit of the immediate write-off', () => {
  it('R-BEL-08: 2.000 € net (2.380 € gross, 380 € VAT stated) is refused as gwg – linear works', async () => {
    const ids = await item('2026-08-03', 2380_00, 380_00);
    const error = await errorOf(await create(ids, { method: 'gwg' }));
    expect(error).toEqual({
      status: 409,
      code: 'ASSET_LOW_VALUE_LIMIT',
      details: { reason: 'above_limit', netCents: 2000_00, netBasis: 'stated', limitCents: 800_00 },
    });
    expect(assetLowValueLimitDetailsSchema.parse(error.details)).toBeDefined();
    await readJson<Asset>(await create(ids, { method: 'linear' }), 201);
  });

  it('R-BEL-08: at the limit (800,00 € net) gwg is taken; 1 cent above it is refused', async () => {
    const at = await item('2026-08-04', 952_00, 152_00);
    const asset = await readJson<Asset>(await create(at, { method: 'gwg' }), 201);
    expect(asset.method).toBe('gwg');
    const above = await item('2026-08-05', 952_01, 152_00);
    expect((await errorOf(await create(above, { method: 'gwg' }))).code).toBe(
      'ASSET_LOW_VALUE_LIMIT',
    );
  });

  it('R-BEL-08: without stated VAT, 900 € gross needs the confirmation; 952,01 € is refused', async () => {
    const confirm = await item('2026-08-06', 900_00, null);
    expect(await errorOf(await create(confirm, { method: 'gwg' }))).toMatchObject({
      status: 409,
      details: { reason: 'confirmation_required', netCents: 900_00, netBasis: 'gross' },
    });
    await readJson<Asset>(await create(confirm, { method: 'gwg', lowValueConfirmed: true }), 201);
    const refused = await item('2026-08-07', 952_01, null);
    expect(
      await errorOf(await create(refused, { method: 'gwg', lowValueConfirmed: true })),
    ).toMatchObject({ status: 409, details: { reason: 'above_limit' } });
  });

  it('R-BEL-08: changing a linear asset above the limit to gwg is refused as well', async () => {
    const ids = await item('2026-08-08', 1190_00, 190_00);
    const asset = await readJson<Asset>(await create(ids, { method: 'linear' }), 201);
    const response = await t.call('PUT', `/${asset.id}`, {
      session: t.sessions.owner,
      body: {
        name: asset.name,
        acquiredOn: asset.acquiredOn,
        method: 'gwg',
        usefulLifeMonths: null,
        categoryId: asset.categoryId,
        note: null,
      },
    });
    expect((await errorOf(response)).code).toBe('ASSET_LOW_VALUE_LIMIT');
  });
});
