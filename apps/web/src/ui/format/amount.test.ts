import { describe, expect, it } from 'vitest';
import { filterAmountInput, formatAmount, readAmount } from './amount.ts';

describe('formatAmount', () => {
  it('formats cents with thousands dots, two decimals and no currency', () => {
    expect(formatAmount(123456)).toBe('1.234,56');
    expect(formatAmount(3990)).toBe('39,90');
    expect(formatAmount(0)).toBe('0,00');
    expect(formatAmount(-3031)).toBe('\u22123' + '0,31');
  });
});

describe('readAmount', () => {
  it('reads German amounts into integer cents', () => {
    expect(readAmount('1.234,56', false)).toBe(123456);
    expect(readAmount('1234,5', false)).toBe(123450);
    expect(readAmount('39,9', false)).toBe(3990);
    expect(readAmount('12', false)).toBe(1200);
    expect(readAmount('12 €', false)).toBe(1200);
  });

  it('reads a leading decimal comma', () => {
    expect(readAmount(',5', false)).toBe(50);
    expect(readAmount(',05', false)).toBe(5);
  });

  it('takes a lone dot with one or two digits as decimal separator', () => {
    expect(readAmount('1234.5', false)).toBe(123450);
    expect(readAmount('39.90', false)).toBe(3990);
    expect(readAmount('1.234', false)).toBe(123400); // grouping, not decimals
  });

  it('is empty for no text and unreadable for nonsense', () => {
    expect(readAmount('', false)).toBeNull();
    expect(readAmount('   ', false)).toBeNull();
    expect(readAmount('abc', false)).toBeUndefined();
    expect(readAmount('1,234.56', false)).toBeUndefined();
    expect(readAmount('12,345', false)).toBeUndefined();
  });

  it('allows a negative amount only with allowNegative', () => {
    expect(readAmount('-30,31', false)).toBeUndefined();
    expect(readAmount('-30,31', true)).toBe(-3031);
    expect(readAmount('\u221230,31', true)).toBe(-3031);
    expect(readAmount('-,5', true)).toBe(-50);
  });

  it('always returns an integer', () => {
    for (const text of ['0,07', '19,99', '0,29', '1.005,95']) {
      expect(Number.isInteger(readAmount(text, false))).toBe(true);
    }
    expect(readAmount('19,99', false)).toBe(1999);
  });
});

describe('filterAmountInput', () => {
  it('drops everything but digits, separators and (optionally) the minus', () => {
    expect(filterAmountInput('12a,3b4', false)).toBe('12,34');
    expect(filterAmountInput('-12', false)).toBe('12');
    expect(filterAmountInput('-12', true)).toBe('-12');
    expect(filterAmountInput('\u221212', true)).toBe('\u221212');
  });
});
