import { describe, expect, it } from 'vitest';
import { daysBetween, formatDate, formatMoney, formatRelativeDays } from './format.ts';

describe('formatMoney', () => {
  it('formats cents in German with a real minus sign', () => {
    expect(formatMoney(123456)).toBe('1.234,56\u00a0€');
    expect(formatMoney(-5)).toBe('\u22120,05\u00a0€');
    expect(formatMoney(0)).toBe('0,00\u00a0€');
  });
});

describe('formatDate', () => {
  it('formats a business day as DD.MM.YYYY', () => {
    expect(formatDate('2027-06-11')).toBe('11.06.2027');
  });

  it('rejects dates that do not exist', () => {
    expect(() => formatDate('2027-02-30')).toThrow(RangeError);
    expect(() => formatDate('11.06.2027')).toThrow(RangeError);
  });
});

describe('formatRelativeDays', () => {
  it('counts whole calendar days, also across month and year ends', () => {
    expect(daysBetween('2027-12-30', '2028-01-02')).toBe(3);
    expect(daysBetween('2028-02-28', '2028-03-01')).toBe(2);
  });

  it('speaks German', () => {
    expect(formatRelativeDays('2027-06-11', '2027-06-11')).toBe('heute');
    expect(formatRelativeDays('2027-06-12', '2027-06-11')).toBe('morgen');
    expect(formatRelativeDays('2027-06-10', '2027-06-11')).toBe('gestern');
    expect(formatRelativeDays('2027-06-16', '2027-06-11')).toBe('in 5 Tagen');
    expect(formatRelativeDays('2027-06-08', '2027-06-11')).toBe('vor 3 Tagen');
  });
});
