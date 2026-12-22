import { describe, expect, it } from 'vitest';
import { foreignRate } from './exchange-rate.ts';

describe('foreignRate', () => {
  it('R-BEL-05: USD 100,00 paid with 93,47 € → 1.069862 USD per EUR', () => {
    expect(foreignRate(10_000, 9347)).toBe('1.069862');
  });

  it('R-BEL-05: rounds the sixth decimal half up and keeps leading zeros', () => {
    expect(foreignRate(10_000, 9200)).toBe('1.086957'); // 1.0869565…
    expect(foreignRate(1, 300)).toBe('0.003333');
    expect(foreignRate(16_250_000, 10_000)).toBe('1625.000000');
  });

  it('refuses what is no positive amount', () => {
    expect(() => foreignRate(0, 100)).toThrow(RangeError);
    expect(() => foreignRate(100, 0)).toThrow(RangeError);
  });
});
