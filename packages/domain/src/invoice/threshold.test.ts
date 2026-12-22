import { describe, expect, it } from 'vitest';
import { assessThreshold } from './threshold.ts';

const assess = (totalCents: number, isFoundingYear = false) =>
  assessThreshold({
    receivedCents: totalCents - 300,
    openCents: 200,
    thisInvoiceCents: 100,
    isFoundingYear,
  });

describe('assessThreshold', () => {
  it('R-KU-07: adds received turnover, open receivables and this invoice', () => {
    expect(
      assessThreshold({
        receivedCents: 99_820_50,
        openCents: 1_134_51,
        thisInvoiceCents: 294_99,
        isFoundingYear: false,
      }),
    ).toEqual({
      receivedCents: 99_820_50,
      openCents: 1_134_51,
      thisInvoiceCents: 294_99,
      totalCents: 101_250_00,
      limitCents: 100_000_00,
      level: 'exceeded',
    });
  });

  it('R-KU-04: warning levels at 80 % and 95 %, exceeded only above the limit', () => {
    expect(assess(79_999_99).level).toBe('ok');
    expect(assess(80_000_00).level).toBe('near_80');
    expect(assess(94_999_99).level).toBe('near_80');
    expect(assess(95_000_00).level).toBe('near_95');
    expect(assess(100_000_00).level).toBe('near_95');
    expect(assess(100_000_01).level).toBe('exceeded');
  });

  it('R-KU-04: the founding year has a limit of 25.000 €', () => {
    expect(assess(20_000_00, true)).toMatchObject({
      totalCents: 20_000_00,
      limitCents: 25_000_00,
      level: 'near_80',
    });
    expect(assess(25_000_01, true).level).toBe('exceeded');
  });
});
