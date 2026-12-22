import { describe, expect, it } from 'vitest';
import { privateCents, receiptTotal } from './amounts.ts';

describe('receipt amounts', () => {
  it('R-BEL-01: the total is the sum of the items; an item without amount counts 0', () => {
    expect(receiptTotal([{ amountCents: 2380 }, { amountCents: 1120 }])).toBe(3500);
    expect(receiptTotal([{ amountCents: 990 }, { amountCents: null }])).toBe(990);
    expect(receiptTotal([])).toBe(0);
  });

  it('R-BEL-10: the private part is rounded commercially – 30 % of 49,90 € = 14,97 €', () => {
    expect(privateCents(4990, 30)).toBe(1497);
    expect(privateCents(4990, 0)).toBe(0);
    expect(privateCents(4990, 100)).toBe(4990);
    // 12,5 cents round up, 0,5 cents round up
    expect(privateCents(125, 10)).toBe(13);
    expect(privateCents(1, 50)).toBe(1);
    expect(privateCents(1, 49)).toBe(0);
  });

  it('R-BEL-10: refuses a share outside 0…100 and a negative amount', () => {
    expect(() => privateCents(1000, 101)).toThrow(RangeError);
    expect(() => privateCents(1000, -1)).toThrow(RangeError);
    expect(() => privateCents(1000, 12.5)).toThrow(RangeError);
    expect(() => privateCents(-1, 10)).toThrow(RangeError);
  });
});
