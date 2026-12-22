import type { AssetRegister } from '@billjack/contracts';
import { formatMoney } from '@billjack/domain';
import { describe, expect, it } from 'vitest';
import { renderAssetRegisterPdf } from '../index.ts';
import { readPdf } from '../testing/pdf-reader.ts';

// An invented year: a notebook bought in July 2026 (36 months), a monitor disposed of in 2027.
const register: AssetRegister = {
  taxYear: 2027,
  locked: false,
  rows: [
    {
      assetId: '01970000-0000-7000-8000-000000000001',
      name: 'Notebook 14 Zoll',
      acquiredOn: '2026-07-14',
      categoryId: '01970000-0000-7000-8000-0000000000c1',
      categoryName: 'Abschreibung Hardware, Möbel',
      method: 'linear',
      usefulLifeMonths: 36,
      costCents: 1500_00,
      basisCents: 1500_00,
      bookValueStartCents: 1250_00,
      additionCents: 0,
      depreciationCents: 500_00,
      bookedCents: 500_00,
      disposedOn: null,
      disposalBookValueCents: 0,
      proceedsCents: null,
      bookValueEndCents: 750_00,
    },
    {
      assetId: '01970000-0000-7000-8000-000000000002',
      name: 'Monitor 32 Zoll',
      acquiredOn: '2027-01-20',
      categoryId: '01970000-0000-7000-8000-0000000000c1',
      categoryName: 'Abschreibung Hardware, Möbel',
      method: 'linear',
      usefulLifeMonths: 36,
      costCents: 1200_00,
      basisCents: 960_00,
      bookValueStartCents: 0,
      additionCents: 960_00,
      depreciationCents: 80_00,
      bookedCents: 0,
      disposedOn: '2027-03-10',
      disposalBookValueCents: 880_00,
      proceedsCents: 400_00,
      bookValueEndCents: 0,
    },
  ],
  totals: {
    bookValueStartCents: 1250_00,
    additionCents: 960_00,
    depreciationCents: 580_00,
    disposalBookValueCents: 880_00,
    bookValueEndCents: 750_00,
  },
  pending: { assetCount: 1, amountCents: 80_00 },
};

const money = (cents: number) => formatMoney(cents).replace('\u00a0', ' ');

describe('the register of fixed assets as PDF (RCP-16)', () => {
  it('R-AFA-03: lists every asset with book values, depreciation, disposal and totals', async () => {
    const pdf = await readPdf(
      await renderAssetRegisterPdf({
        register,
        companyName: 'Nordlicht Webstudio',
        asOf: '2028-01-10T09:00:00.000Z',
      }),
    );
    expect(pdf.text).toContain('Anlageverzeichnis 2027');
    expect(pdf.text).toContain('Notebook 14 Zoll');
    expect(pdf.text).toContain('14.07.2026');
    expect(pdf.text).toContain('linear, 36 Monate');
    expect(pdf.text).toContain(money(1250_00));
    expect(pdf.text).toContain(money(750_00));
    expect(pdf.text).toContain('davon abzuschreiben');
    expect(pdf.text).toContain('Abgang am 10.03.2027');
    expect(pdf.text).toContain(money(880_00));
    expect(pdf.text).toContain('Summe');
    expect(pdf.text).toContain(money(580_00));
    expect(pdf.text).toContain('Noch nicht gebucht');
    expect(pdf.text).toContain('Stand 10.01.2028');
  });

  it('an empty year says so; the same input gives the same bytes', async () => {
    const empty: AssetRegister = {
      ...register,
      rows: [],
      totals: {
        bookValueStartCents: 0,
        additionCents: 0,
        depreciationCents: 0,
        disposalBookValueCents: 0,
        bookValueEndCents: 0,
      },
      pending: { assetCount: 0, amountCents: 0 },
      locked: true,
    };
    const input = { register: empty, companyName: '', asOf: '2028-01-10T09:00:00.000Z' };
    const first = await renderAssetRegisterPdf(input);
    const pdf = await readPdf(first);
    expect(pdf.text).toContain('Keine Anlagegüter in diesem Jahr.');
    expect(pdf.text).toContain('das Jahr ist abgeschlossen');
    expect(Buffer.from(await renderAssetRegisterPdf(input)).equals(Buffer.from(first))).toBe(true);
  });
});
