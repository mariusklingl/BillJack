import { describe, expect, it } from 'vitest';
import { formatRate, parseRate, rateInputText } from './rate.ts';

describe('rate', () => {
  it('reads the rate in hundredths of a percent, without floats', () => {
    expect(parseRate('30')).toBe(3000);
    expect(parseRate('27,5')).toBe(2750);
    expect(parseRate('33,33')).toBe(3333);
    expect(parseRate(' 0,01 % ')).toBe(1);
    expect(parseRate('100')).toBe(10_000);
    expect(parseRate('0')).toBe(0);
    expect(parseRate('12.5')).toBe(1250);
  });

  it('knows an empty field and refuses what is no rate', () => {
    expect(parseRate('  ')).toBeNull();
    for (const text of ['100,01', '101', '-5', '30,123', 'dreißig', '1e2', '30,']) {
      expect(parseRate(text), text).toBeUndefined();
    }
  });

  it('shows the rate German, without trailing zeros', () => {
    expect(rateInputText(3000)).toBe('30');
    expect(rateInputText(2750)).toBe('27,5');
    expect(rateInputText(3333)).toBe('33,33');
    expect(rateInputText(5)).toBe('0,05');
    expect(formatRate(2550)).toBe('25,5\u00a0%');
  });
});
