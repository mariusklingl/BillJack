import { describe, expect, it } from 'vitest';
import {
  formatBasisPoints,
  formatDate,
  formatIban,
  formatQuantity,
  foreignCountryLine,
  wordBreaks,
} from './format.ts';

describe('format', () => {
  it('formats quantities from thousandths', () => {
    expect(formatQuantity(1500)).toBe('1,5');
    expect(formatQuantity(3000)).toBe('3');
    expect(formatQuantity(250)).toBe('0,25');
    expect(formatQuantity(1234567)).toBe('1.234,567');
    expect(formatQuantity(-1500)).toBe('\u22121,5');
  });

  it('formats dates, IBANs, percentages and countries', () => {
    expect(formatDate('2027-06-04')).toBe('04.06.2027');
    expect(() => formatDate('4.6.2027')).toThrow();
    expect(formatIban('de89370400440532013000')).toBe('DE89 3704 0044 0532 0130 00');
    expect(formatBasisPoints(750)).toBe('7,5\u00a0%');
    expect(formatBasisPoints(1000)).toBe('10\u00a0%');
    expect(foreignCountryLine('DE')).toBeNull();
    expect(foreignCountryLine(null)).toBeNull();
    expect(foreignCountryLine('AT')).toBe('ÖSTERREICH');
  });

  it('breaks only very long words', () => {
    expect(wordBreaks('Weiterentwicklung')).toEqual(['Weiterentwicklung']);
    const url = `https://example.test/${'abcdefgh'.repeat(6)}`;
    const parts = wordBreaks(url);
    expect(parts.join('')).toBe(url);
    expect(parts.every((part) => part.length <= 16)).toBe(true);
  });
});
