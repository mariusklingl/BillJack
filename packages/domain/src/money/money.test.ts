import { describe, expect, it } from 'vitest';
import {
  addCents,
  allocateCents,
  divideRoundHalfUp,
  formatMoney,
  multiplyByQuantity,
  parseMoney,
  splitCents,
} from './money.ts';

const NBSP = '\u00a0';

describe('money arithmetic', () => {
  it('R-GELD-01: adds integer cents and refuses fractions or unsafe values', () => {
    expect(addCents(19_99, 1, -50)).toBe(19_50);
    expect(addCents()).toBe(0);
    expect(() => addCents(0.5)).toThrow(RangeError);
    expect(() => addCents(Number.MAX_SAFE_INTEGER, 1)).toThrow(RangeError);
  });

  it('R-GELD-02: rounds commercially, half away from zero', () => {
    expect(divideRoundHalfUp(5n, 10n)).toBe(1n);
    expect(divideRoundHalfUp(4n, 10n)).toBe(0n);
    expect(divideRoundHalfUp(-5n, 10n)).toBe(-1n);
    expect(divideRoundHalfUp(-4n, 10n)).toBe(0n);
    expect(divideRoundHalfUp(15n, 10n)).toBe(2n);
  });

  it('R-GELD-02: line amount = quantity (thousandths) × unit price, rounded to cents', () => {
    // 1.5 h × 85,00 € = 127,50 €
    expect(multiplyByQuantity(85_00, 1_500)).toBe(127_50);
    // 0.333 × 10,00 € = 3,33 €
    expect(multiplyByQuantity(10_00, 333)).toBe(3_33);
    // 0.125 × 0,10 € = 0,0125 € → 0,01 €; 0.125 × 0,20 € = 0,025 € → 0,03 €
    expect(multiplyByQuantity(10, 125)).toBe(1);
    expect(multiplyByQuantity(20, 125)).toBe(3);
    // negative unit price (discount line)
    expect(multiplyByQuantity(-20, 125)).toBe(-3);
    expect(multiplyByQuantity(12_34, 0)).toBe(0);
    expect(() => multiplyByQuantity(100, 1.5)).toThrow(RangeError);
  });

  it('R-GELD-03: the total of rounded lines is not recomputed from a gross total', () => {
    const lines = [multiplyByQuantity(33, 500), multiplyByQuantity(33, 500)];
    expect(lines).toEqual([17, 17]);
    expect(addCents(...lines)).toBe(34); // not round(0.33 × 1) = 33
  });

  it('allocates without remainder, largest remainders first', () => {
    expect(allocateCents(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocateCents(-100, [1, 1, 1])).toEqual([-34, -33, -33]);
    expect(allocateCents(1_000, [70, 30])).toEqual([700, 300]);
    expect(allocateCents(5, [1, 0, 1])).toEqual([3, 0, 2]);
    expect(allocateCents(0, [3, 4])).toEqual([0, 0]);
    expect(splitCents(1_00, 3)).toEqual([34, 33, 33]);
    for (const [total, weights] of [
      [99_99, [1, 2, 3, 4]],
      [1, [5, 5, 5]],
      [-12_345, [7, 11, 13]],
    ] as const) {
      expect(addCents(...allocateCents(total, weights))).toBe(total);
    }
  });

  it('rejects allocations that cannot be distributed', () => {
    expect(() => allocateCents(100, [])).toThrow(RangeError);
    expect(() => allocateCents(100, [0, 0])).toThrow(RangeError);
    expect(() => allocateCents(100, [-1, 2])).toThrow(RangeError);
    expect(() => splitCents(100, 0)).toThrow(RangeError);
  });
});

describe('parseMoney', () => {
  it.each([
    ['0', 0],
    ['0,00', 0],
    ['-0,00', 0],
    ['1234,5', 1234_50],
    ['1.234,50', 1234_50],
    ['1.234,56 €', 1234_56],
    ['1.234.567,89', 1_234_567_89],
    ['12', 12_00],
    ['0,07', 7],
    ['-12,30', -12_30],
    ['\u221212,30\u00a0€', -12_30],
    ['  99,9 EUR ', 99_90],
  ])('R-GELD-01: parses %j as %i cents', (input, cents) => {
    expect(parseMoney(input)).toBe(cents);
  });

  it.each([
    '',
    'abc',
    '1,234.56',
    '1,234',
    '1.23,00',
    '12.34',
    '1,2,3',
    '0,001',
    '1e3',
    '--1',
    '99999999999999999,00',
  ])('R-GELD-01: rejects %j', (input) => {
    expect(parseMoney(input)).toBeNull();
  });
});

describe('formatMoney', () => {
  it.each([
    [0, `0,00${NBSP}€`],
    [5, `0,05${NBSP}€`],
    [123456, `1.234,56${NBSP}€`],
    [-123456, `\u22121.234,56${NBSP}€`],
    [123456789, `1.234.567,89${NBSP}€`],
    [-1, `\u22120,01${NBSP}€`],
    [100_000_00, `100.000,00${NBSP}€`],
  ])('R-GELD-04: formats %i cents as %j', (cents, text) => {
    expect(formatMoney(cents)).toBe(text);
  });

  it('R-GELD-04: shows other currencies by their code', () => {
    expect(formatMoney(19_99, 'USD')).toBe(`19,99${NBSP}USD`);
  });

  it('R-GELD-01: formatting and parsing round-trip', () => {
    for (const cents of [0, 1, -1, 99, 1234_56, -1_234_567_89]) {
      expect(parseMoney(formatMoney(cents))).toBe(cents);
    }
  });
});
