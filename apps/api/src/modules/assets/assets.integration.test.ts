import type {
  Asset,
  AssetListItem,
  AssetPrefill,
  AssetRegister,
  BookDepreciationResult,
} from '@billjack/contracts';
import { schema } from '@billjack/db';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { euerTotals, yearEndSummary } from '../reports/public.ts';
import { assetsEuerSource } from './euer-source.ts';
import { bookDepreciationJob } from './jobs.ts';
import {
  categoryId,
  errorOf,
  expenseReceipt,
  lockYear,
  payReceipt,
  readJson,
  startAssetsBed,
  writeCounts,
  type AssetsBed,
} from './testing.ts';

// The testbed's clock stands at 2027-03-05; 2026 is over, 2027 runs.
let t: AssetsBed;

beforeAll(async () => {
  t = await startAssetsBed();
}, 120_000);

afterAll(async () => {
  await t.bed.close();
});

const year = (y: number) => ({ from: `${String(y)}-01-01`, to: `${String(y)}-12-31` });

/** The non-cash bookings of the assets source on one EÜR position in a year. */
async function onPosition(position: string, y: number): Promise<number> {
  const bookings = await t.inA((ctx) => assetsEuerSource.bookings(ctx, year(y)));
  return bookings
    .filter((booking) => booking.positionKey === position)
    .reduce((sum, booking) => sum + booking.amountCents, 0);
}

async function notebook(
  receiptDate = '2026-07-14',
  amountCents = 1500_00,
): Promise<{ receiptId: string; itemId: string }> {
  const { receipt, itemId } = await expenseReceipt(t, {
    receiptDate,
    categoryKey: 'depreciation_movable',
    amountCents,
    statedTaxCents: Math.round((amountCents * 19) / 119),
  });
  await payReceipt(t, receipt, receiptDate);
  return { receiptId: receipt.id, itemId };
}

async function create(
  ids: { receiptId: string; itemId: string },
  terms: Partial<{
    name: string;
    acquiredOn: string;
    method: string;
    usefulLifeMonths: number | null;
    categoryId: string;
  }> = {},
  session = t.sessions.owner,
): Promise<Response> {
  return t.call('POST', '', {
    session,
    body: {
      receiptId: ids.receiptId,
      receiptItemId: ids.itemId,
      name: 'Notebook 14 Zoll',
      acquiredOn: '2026-07-14',
      method: 'linear',
      usefulLifeMonths: 36,
      categoryId: await categoryId(t, 'depreciation_movable'),
      note: null,
      ...terms,
    },
  });
}

describe('fixed assets: creating and the EÜR (R-AFA-01, R-AFA-02)', () => {
  let ids: { receiptId: string; itemId: string };
  let asset: Asset;
  let expenseBefore: number;

  beforeAll(async () => {
    expenseBefore = (await t.inA((ctx) => euerTotals(ctx, { year: 2026 }))).expenseCents;
    ids = await notebook();
  });

  it('R-AFA-01 prefill classifies the item by its net amount and reads only', async () => {
    const before = await writeCounts(t);
    const prefill = await readJson<AssetPrefill>(
      await t.call('GET', `/prefill?receiptId=${ids.receiptId}&receiptItemId=${ids.itemId}`, {
        session: t.sessions.readonly,
      }),
    );
    expect(prefill).toMatchObject({
      receiptId: ids.receiptId,
      receiptItemId: ids.itemId,
      name: 'Notebook 14 Zoll',
      acquiredOn: '2026-07-14',
      costCents: 1500_00,
      classification: { class: 'asset', netBasis: 'stated' },
      suggestedMethod: 'linear',
      suggestedCategoryId: await categoryId(t, 'depreciation_movable'),
      assetId: null,
    });
    expect(await writeCounts(t)).toEqual(before);
  });

  it('R-AFA-02 creating books the years that are over: July with 36 months → 250 € in 2026', async () => {
    asset = await readJson<Asset>(await create(ids), 201);
    expect(asset).toMatchObject({
      basisCents: 1500_00,
      bookedCents: 250_00,
      bookValueCents: 1250_00,
      pendingCents: 0,
      removable: false,
    });
    expect(asset.schedule.map((y) => [y.taxYear, y.plannedCents, y.bookedCents])).toEqual([
      [2026, 250_00, 250_00],
      [2027, 500_00, 0],
      [2028, 500_00, 0],
      [2029, 250_00, 0],
    ]);
    const allocations = await t.inA((ctx) =>
      ctx.db.select().from(schema.allocations).where(eq(schema.allocations.kind, 'depreciation')),
    );
    expect(allocations.map((row) => [row.amountCents, row.recognizedOn])).toEqual([
      [-250_00, '2026-12-31'],
    ]);
  });

  it('R-AFA-02 the depreciation lands on Abschreibung beweglich; the purchase itself is neutral', async () => {
    expect(await onPosition('euer.ba.afa_beweglich', 2026)).toBe(-250_00 + 1500_00);
    const totals = await t.inA((ctx) => euerTotals(ctx, { year: 2026 }));
    expect(totals.expenseCents - expenseBefore).toBe(250_00);
  });

  it('the same item cannot become a second asset', async () => {
    const error = await errorOf(await create(ids));
    expect(error).toEqual({
      status: 409,
      code: 'ASSET_ITEM_TAKEN',
      details: { assetId: asset.id },
    });
  });

  it('R-AFA-02 the year still to book blocks its year-end; "jetzt buchen" books it', async () => {
    expect((await t.inA((ctx) => yearEndSummary(ctx, 2027))).openBlockers).toContain(
      'depreciation_pending',
    );
    expect((await t.inA((ctx) => yearEndSummary(ctx, 2026))).openBlockers).not.toContain(
      'depreciation_pending',
    );
    const result = await readJson<BookDepreciationResult>(
      await t.call('POST', '/depreciation/book', {
        session: t.sessions.member,
        body: { year: 2027 },
      }),
    );
    expect(result).toEqual({ taxYear: 2027, bookings: 1, amountCents: 500_00 });
    const again = await readJson<BookDepreciationResult>(
      await t.call('POST', '/depreciation/book', {
        session: t.sessions.member,
        body: { year: 2027 },
      }),
    );
    expect(again).toEqual({ taxYear: 2027, bookings: 0, amountCents: 0 });
    expect((await t.inA((ctx) => yearEndSummary(ctx, 2027))).openBlockers).not.toContain(
      'depreciation_pending',
    );
  });

  it('booking a year to come is refused', async () => {
    const error = await errorOf(
      await t.call('POST', '/depreciation/book', {
        session: t.sessions.owner,
        body: { year: 2028 },
      }),
    );
    expect(error.status).toBe(400);
    expect(error.code).toBe('VALIDATION_FAILED');
  });

  it('a change of the terms books the difference in open years', async () => {
    const software = await categoryId(t, 'depreciation_software');
    const updated = await readJson<Asset>(
      await t.call('PUT', `/${asset.id}`, {
        session: t.sessions.owner,
        body: {
          name: 'Notebook 14 Zoll',
          acquiredOn: '2026-07-14',
          method: 'linear',
          usefulLifeMonths: 60,
          categoryId: software,
          note: 'Nutzungsdauer angepasst',
        },
      }),
    );
    // 60 months: 2026 = 150 €, 2027 = 300 €.
    expect(updated.schedule.slice(0, 2).map((y) => [y.plannedCents, y.bookedCents])).toEqual([
      [150_00, 150_00],
      [300_00, 300_00],
    ]);
    expect(updated.bookedCents).toBe(450_00);
    // The old category gives back what was booked on it; the new one carries the schedule.
    expect(await onPosition('euer.ba.afa_beweglich', 2026)).toBe(1500_00);
    expect(await onPosition('euer.ba.afa_immateriell', 2026)).toBe(-150_00);
    expect(await onPosition('euer.ba.afa_immateriell', 2027)).toBe(-300_00);
    // Back to the first terms, for the examples below.
    await readJson<Asset>(
      await t.call('PUT', `/${asset.id}`, {
        session: t.sessions.owner,
        body: {
          name: 'Notebook 14 Zoll',
          acquiredOn: '2026-07-14',
          method: 'linear',
          usefulLifeMonths: 36,
          categoryId: await categoryId(t, 'depreciation_movable'),
          note: null,
        },
      }),
    );
  });

  it('R-AFA-03 a disposal in the second year: depreciation to the month, residual book value', async () => {
    const disposed = await readJson<Asset>(
      await t.call('POST', `/${asset.id}/dispose`, {
        session: t.sessions.owner,
        body: { kind: 'sale', disposedOn: '2027-03-01', proceedsCents: 400_00, note: null },
      }),
    );
    // January to March 2027: 3 of 36 months = 125 €; 1500 − 250 − 125 = 1125 € left.
    expect(disposed.disposal).toEqual({
      kind: 'sale',
      disposedOn: '2027-03-01',
      proceedsCents: 400_00,
      invoiceId: null,
      bookValueCents: 1125_00,
      note: null,
    });
    expect(disposed.schedule.map((y) => [y.taxYear, y.plannedCents, y.bookedCents])).toEqual([
      [2026, 250_00, 250_00],
      [2027, 125_00, 125_00],
    ]);
    expect(disposed.bookValueCents).toBe(0);
    expect(await onPosition('euer.ba.afa_beweglich', 2027)).toBe(-125_00);
    expect(await onPosition('euer.ba.restbuchwert', 2027)).toBe(-1125_00);
    const second = await errorOf(
      await t.call('POST', `/${asset.id}/dispose`, {
        session: t.sessions.owner,
        body: { kind: 'scrapped', disposedOn: '2027-03-02', proceedsCents: 0, note: null },
      }),
    );
    expect(second).toEqual({ status: 409, code: 'ASSET_DISPOSED', details: undefined });
  });

  it('the register of 2027 shows the disposal; as PDF too', async () => {
    const register = await readJson<AssetRegister>(
      await t.call('GET', '/register?year=2027', { session: t.sessions.readonly }),
    );
    const row = register.rows.find((entry) => entry.assetId === asset.id);
    expect(row).toMatchObject({
      bookValueStartCents: 1250_00,
      additionCents: 0,
      depreciationCents: 125_00,
      disposedOn: '2027-03-01',
      disposalBookValueCents: 1125_00,
      proceedsCents: 400_00,
      bookValueEndCents: 0,
    });
    const pdf = await t.call('GET', '/register/pdf?year=2027', { session: t.sessions.readonly });
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toContain('application/pdf');
    expect(
      Buffer.from(await pdf.arrayBuffer())
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
  });
});

describe('fixed assets: what is refused', () => {
  it('R-AFA-01 a draft receipt is not eligible', async () => {
    const { receipt, itemId } = await expenseReceipt(t, {
      receiptDate: '2027-02-01',
      categoryKey: 'depreciation_movable',
      amountCents: 900_00,
      finalized: false,
    });
    const error = await errorOf(
      await create({ receiptId: receipt.id, itemId }, { acquiredOn: '2027-02-01' }),
    );
    expect(error).toEqual({
      status: 409,
      code: 'ASSET_ITEM_NOT_ELIGIBLE',
      details: { reason: 'not_finalized' },
    });
  });

  it('validation: a linear method needs a useful life; an income category is no target', async () => {
    const ids = await notebook('2027-02-02', 1100_00);
    const missing = await errorOf(
      await create(ids, { acquiredOn: '2027-02-02', usefulLifeMonths: null }),
    );
    expect(missing.status).toBe(400);
    expect(missing.code).toBe('VALIDATION_FAILED');
    const income = await errorOf(
      await create(ids, {
        acquiredOn: '2027-02-02',
        categoryId: await categoryId(t, 'asset_sale'),
      }),
    );
    expect(income.status).toBe(400);
    expect(income.code).toBe('VALIDATION_FAILED');
  });

  it('401 without a session, 403 for read-only, 404 for another workspace', async () => {
    const ids = await notebook('2027-02-03', 1000_00);
    expect((await t.call('GET', '', {})).status).toBe(401);
    expect((await create(ids, { acquiredOn: '2027-02-03' }, t.sessions.readonly)).status).toBe(403);
    const asset = await readJson<Asset>(await create(ids, { acquiredOn: '2027-02-03' }), 201);
    for (const [method, path, body] of [
      ['GET', `/${asset.id}`, undefined],
      [
        'PUT',
        `/${asset.id}`,
        {
          name: 'x',
          acquiredOn: '2027-02-03',
          method: 'gwg',
          usefulLifeMonths: null,
          categoryId: asset.categoryId,
          note: null,
        },
      ],
      [
        'POST',
        `/${asset.id}/dispose`,
        { kind: 'scrapped', disposedOn: '2027-03-01', proceedsCents: 0, note: null },
      ],
      ['DELETE', `/${asset.id}`, undefined],
    ] as const) {
      const response = await t.call(method, path, { session: t.sessions.ownerB, body });
      expect(response.status, `${method} ${path}`).toBe(404);
    }
    expect((await t.call('DELETE', `/${asset.id}`, { session: t.sessions.readonly })).status).toBe(
      403,
    );
    // An asset of the running year has no booking yet and can be removed.
    expect(asset.removable).toBe(true);
    expect((await t.call('DELETE', `/${asset.id}`, { session: t.sessions.member })).status).toBe(
      204,
    );
    expect((await t.call('GET', `/${asset.id}`, { session: t.sessions.owner })).status).toBe(404);
  });

  it('GETs never write', async () => {
    const before = await writeCounts(t);
    for (const path of ['', '?status=active', '/register?year=2026', '/register?year=2027']) {
      expect((await t.call('GET', path, { session: t.sessions.owner })).status).toBe(200);
    }
    await readJson<{ items: AssetListItem[] }>(
      await t.call('GET', '', { session: t.sessions.owner }),
    );
    expect(await writeCounts(t)).toEqual(before);
  });
});

describe('fixed assets: concurrency and the job', () => {
  it('two creations of the same item at once: one asset', async () => {
    const ids = await notebook('2026-09-10', 1200_00);
    const responses = await Promise.all([
      create(ids, { acquiredOn: '2026-09-10' }),
      create(ids, { acquiredOn: '2026-09-10' }),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
  });

  it('two "jetzt buchen" at once book once', async () => {
    const ids = await notebook('2026-10-05', 1800_00);
    const asset = await readJson<Asset>(await create(ids, { acquiredOn: '2026-10-05' }), 201);
    const results = await Promise.all([
      t.call('POST', '/depreciation/book', { session: t.sessions.owner, body: { year: 2027 } }),
      t.call('POST', '/depreciation/book', { session: t.sessions.owner, body: { year: 2027 } }),
    ]);
    const bodies = await Promise.all(
      results.map((response) => readJson<BookDepreciationResult>(response)),
    );
    expect(bodies.reduce((sum, body) => sum + body.bookings, 0)).toBeGreaterThanOrEqual(1);
    const after = await readJson<Asset>(
      await t.call('GET', `/${asset.id}`, { session: t.sessions.owner }),
    );
    // 2026: 3 of 36 months = 150 €; 2027: 600 € – each booked exactly once.
    expect(after.schedule.slice(0, 2).map((y) => y.bookedCents)).toEqual([150_00, 600_00]);
  });

  it('the nightly job books the years that are over and nothing twice', async () => {
    await t.inA((ctx) => bookDepreciationJob.handle(ctx, {}));
    const before = await writeCounts(t);
    await t.inA((ctx) => bookDepreciationJob.handle(ctx, {}));
    expect(await writeCounts(t)).toEqual(before);
  });
});

describe('fixed assets: a locked year stays unchanged (R-ZUO-08)', () => {
  it('nothing of a locked year changes; changes of terms and bookings there are refused', async () => {
    const ids = await notebook('2026-05-20', 2400_00);
    const asset = await readJson<Asset>(await create(ids, { acquiredOn: '2026-05-20' }), 201);
    // A receipt paid in 2026 that becomes an asset only after the year is closed.
    const late = await notebook('2026-11-11', 950_00);
    const totals2026 = await t.inA((ctx) => euerTotals(ctx, { year: 2026 }));
    const bookings2026 = await t.inA((ctx) => assetsEuerSource.bookings(ctx, year(2026)));
    await lockYear(t, 2026);

    const change = await errorOf(
      await t.call('PUT', `/${asset.id}`, {
        session: t.sessions.owner,
        body: {
          name: 'Kamera',
          acquiredOn: '2026-05-20',
          method: 'linear',
          usefulLifeMonths: 84,
          categoryId: asset.categoryId,
          note: null,
        },
      }),
    );
    expect(change).toEqual({ status: 409, code: 'ASSET_YEAR_LOCKED', details: { taxYear: 2026 } });
    const book = await errorOf(
      await t.call('POST', '/depreciation/book', {
        session: t.sessions.owner,
        body: { year: 2026 },
      }),
    );
    expect(book).toEqual({ status: 409, code: 'ASSET_YEAR_LOCKED', details: { taxYear: 2026 } });
    const remove = await errorOf(
      await t.call('DELETE', `/${asset.id}`, { session: t.sessions.owner }),
    );
    expect(remove).toEqual({ status: 409, code: 'ASSET_HAS_BOOKINGS', details: undefined });

    // Name and note may still change; a new asset from a receipt paid in 2026 is refused.
    const renamed = await readJson<Asset>(
      await t.call('PUT', `/${asset.id}`, {
        session: t.sessions.owner,
        body: {
          name: 'Kamera mit Objektiv',
          acquiredOn: '2026-05-20',
          method: 'linear',
          usefulLifeMonths: 36,
          categoryId: asset.categoryId,
          note: 'umbenannt',
        },
      }),
    );
    expect(renamed.name).toBe('Kamera mit Objektiv');
    expect(renamed.editable).toBe(false);
    const refused = await errorOf(await create(late, { acquiredOn: '2027-01-02' }));
    expect(refused).toEqual({
      status: 409,
      code: 'ASSET_YEAR_LOCKED',
      details: { taxYear: 2026 },
    });

    // Booking 2027 and the job leave 2026 as it was.
    await t.call('POST', '/depreciation/book', { session: t.sessions.owner, body: { year: 2027 } });
    await t.inA((ctx) => bookDepreciationJob.handle(ctx, {}));
    expect(await t.inA((ctx) => assetsEuerSource.bookings(ctx, year(2026)))).toEqual(bookings2026);
    expect(await t.inA((ctx) => euerTotals(ctx, { year: 2026 }))).toEqual(totals2026);
    const register = await readJson<AssetRegister>(
      await t.call('GET', '/register?year=2026', { session: t.sessions.owner }),
    );
    expect(register.locked).toBe(true);
    expect(register.pending).toEqual({ assetCount: 0, amountCents: 0 });
  });
});
