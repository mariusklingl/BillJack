import { describe, expect, it } from 'vitest';
import { classifyAcquisition, lowValueCheck, suggestedMethod } from './classify.ts';
import {
  depreciationOfYear,
  depreciationSchedule,
  type DepreciationScheduleInput,
} from './schedule.ts';

const linear = (input: Partial<DepreciationScheduleInput> = {}): DepreciationScheduleInput => ({
  basisCents: 1500_00,
  acquiredOn: '2026-07-14',
  method: 'linear',
  usefulLifeMonths: 36,
  ...input,
});

const amounts = (input: DepreciationScheduleInput) =>
  depreciationSchedule(input).years.map((year) => [year.taxYear, year.months, year.amountCents]);

describe('linear depreciation by month (R-AFA-02)', () => {
  it('R-AFA-02: acquired in July, useful life 36 months – 6, 12, 12 and 6 months', () => {
    expect(amounts(linear())).toEqual([
      [2026, 6, 250_00],
      [2027, 12, 500_00],
      [2028, 12, 500_00],
      [2029, 6, 250_00],
    ]);
    const schedule = depreciationSchedule(linear());
    expect(schedule.totalCents).toBe(1500_00);
    expect(schedule.residualCents).toBe(0);
    expect(schedule.years.map((year) => year.bookValueEndCents)).toEqual([
      1250_00, 750_00, 250_00, 0,
    ]);
  });

  it('R-AFA-02: the rounding rest goes into the last rate', () => {
    // 1.000,00 € over 36 months from July: 166,666… → 166,66 · 333,33 · 333,33 · rest 166,68.
    expect(amounts(linear({ basisCents: 1000_00 }))).toEqual([
      [2026, 6, 166_66],
      [2027, 12, 333_33],
      [2028, 12, 333_33],
      [2029, 6, 166_68],
    ]);
  });

  it('R-AFA-02: the month of acquisition counts in full, also on its last day', () => {
    expect(
      amounts(linear({ acquiredOn: '2026-12-31', basisCents: 1200_00, usefulLifeMonths: 12 })),
    ).toEqual([
      [2026, 1, 100_00],
      [2027, 11, 1100_00],
    ]);
    expect(
      amounts(linear({ acquiredOn: '2026-01-01', basisCents: 1200_00, usefulLifeMonths: 12 })),
    ).toEqual([[2026, 12, 1200_00]]);
  });

  it('R-AFA-02: a basis of 0 (fully private) gives nothing to write off', () => {
    const schedule = depreciationSchedule(linear({ basisCents: 0 }));
    expect(schedule.totalCents).toBe(0);
    expect(schedule.years.every((year) => year.amountCents === 0)).toBe(true);
  });

  it('R-AFA-02 property: the parts add up to the basis, to the cent, and are never negative', () => {
    // A deterministic pseudo-random walk over bases, days and useful lives.
    let seed = 20_261_222;
    const next = (bound: number) => {
      seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
      return seed % bound;
    };
    for (let run = 0; run < 2000; run += 1) {
      const basis = next(10_000_000_00);
      const year = 2020 + next(10);
      const month = 1 + next(12);
      const life = 1 + next(240);
      const input = linear({
        basisCents: basis,
        acquiredOn: `${String(year)}-${String(month).padStart(2, '0')}-15`,
        usefulLifeMonths: life,
      });
      const schedule = depreciationSchedule(input);
      const total = schedule.years.reduce((sum, entry) => sum + entry.amountCents, 0);
      expect(total).toBe(basis);
      expect(schedule.years.every((entry) => entry.amountCents >= 0)).toBe(true);
      expect(schedule.years.reduce((sum, entry) => sum + entry.months, 0)).toBe(life);
      expect(schedule.years.at(-1)?.bookValueEndCents).toBe(0);
    }
  });
});

describe('immediate write-off', () => {
  it('R-AFA-01: a low-value asset is written off in full in the year of acquisition', () => {
    expect(
      amounts({ ...linear({ basisCents: 799_00 }), method: 'gwg', usefulLifeMonths: null }),
    ).toEqual([[2026, 6, 799_00]]);
  });

  it('R-AFA-01: computer hardware with one year of useful life is written off in full in the year of acquisition', () => {
    expect(
      amounts({
        ...linear({ basisCents: 1899_00 }),
        method: 'one_year_digital',
        usefulLifeMonths: 12,
      }),
    ).toEqual([[2026, 6, 1899_00]]);
  });
});

describe('disposal (R-AFA-03)', () => {
  it('R-AFA-03: disposed in the second year – depreciation up to the month of disposal, the rest is the residual book value', () => {
    const schedule = depreciationSchedule(linear({ disposedOn: '2027-03-10' }));
    expect(schedule.years.map((year) => [year.taxYear, year.months, year.amountCents])).toEqual([
      [2026, 6, 250_00],
      [2027, 3, 125_00],
    ]);
    expect(schedule.residualCents).toBe(1125_00);
    expect(schedule.totalCents + schedule.residualCents).toBe(1500_00);
  });

  it('R-AFA-03: years before the disposal keep their amounts', () => {
    const plain = depreciationSchedule(linear({ basisCents: 1000_00 }));
    const disposed = depreciationSchedule(
      linear({ basisCents: 1000_00, disposedOn: '2028-05-02' }),
    );
    expect(depreciationOfYear(disposed, 2026)).toBe(depreciationOfYear(plain, 2026));
    expect(depreciationOfYear(disposed, 2027)).toBe(depreciationOfYear(plain, 2027));
    expect(depreciationOfYear(disposed, 2028)).toBe(share(1000_00, 5, 36));
    expect(disposed.totalCents + disposed.residualCents).toBe(1000_00);
  });

  it('R-AFA-03: disposed after the end of the useful life – nothing is left', () => {
    const schedule = depreciationSchedule(linear({ disposedOn: '2031-01-05' }));
    expect(schedule.totalCents).toBe(1500_00);
    expect(schedule.residualCents).toBe(0);
  });

  it('R-AFA-03: disposed in the month of the plan end – the last rate is the full rest', () => {
    const schedule = depreciationSchedule(
      linear({ basisCents: 1000_00, disposedOn: '2029-06-30' }),
    );
    expect(depreciationOfYear(schedule, 2029)).toBe(166_68);
    expect(schedule.residualCents).toBe(0);
  });

  it('R-AFA-03: a low-value asset disposed in its first year has no residual book value', () => {
    const schedule = depreciationSchedule({
      ...linear({ basisCents: 600_00, disposedOn: '2026-09-01' }),
      method: 'gwg',
      usefulLifeMonths: null,
    });
    expect(schedule.totalCents).toBe(600_00);
    expect(schedule.residualCents).toBe(0);
  });

  it('a disposal before the acquisition is refused', () => {
    expect(() => depreciationSchedule(linear({ disposedOn: '2026-07-01' }))).toThrow(RangeError);
  });
});

describe('limits of R-BEL-08', () => {
  it('R-BEL-08: the limits apply without VAT; stated VAT is taken off', () => {
    expect(classifyAcquisition({ grossCents: 952_00, statedTaxCents: 152_00 })).toEqual({
      netCents: 800_00,
      netBasis: 'stated',
      class: 'low_value',
    });
    expect(classifyAcquisition({ grossCents: 952_01, statedTaxCents: 152_00 }).class).toBe('asset');
    expect(classifyAcquisition({ grossCents: 250_00, statedTaxCents: null }).class).toBe(
      'work_equipment',
    );
  });

  it('R-BEL-08: without stated VAT the gross amount counts (cautious reading)', () => {
    const result = classifyAcquisition({ grossCents: 900_00, statedTaxCents: null });
    expect(result).toEqual({ netCents: 900_00, netBasis: 'gross', class: 'asset' });
    expect(suggestedMethod(result)).toBe('linear');
    expect(suggestedMethod(classifyAcquisition({ grossCents: 500_00, statedTaxCents: 0 }))).toBe(
      'gwg',
    );
  });

  it('R-BEL-08: an immediate write-off (gwg) only up to 800 € net – at the limit yes, 1 cent above no', () => {
    expect(lowValueCheck({ grossCents: 952_00, statedTaxCents: 152_00 })).toBe('allowed');
    expect(lowValueCheck({ grossCents: 952_01, statedTaxCents: 152_00 })).toBe('refused');
    // The example of the review: 2.380 € gross with 380 € VAT stated – 2.000 € net.
    expect(lowValueCheck({ grossCents: 2380_00, statedTaxCents: 380_00 })).toBe('refused');
  });

  it('R-BEL-08: without stated VAT – up to 800 € gross yes, up to 952 € only confirmed, above no', () => {
    expect(lowValueCheck({ grossCents: 800_00, statedTaxCents: null })).toBe('allowed');
    expect(lowValueCheck({ grossCents: 800_01, statedTaxCents: null })).toBe('confirm');
    expect(lowValueCheck({ grossCents: 952_00, statedTaxCents: 0 })).toBe('confirm');
    expect(lowValueCheck({ grossCents: 952_01, statedTaxCents: null })).toBe('refused');
  });
});

function share(basis: number, part: number, whole: number): number {
  return Math.floor((basis * part) / whole);
}
