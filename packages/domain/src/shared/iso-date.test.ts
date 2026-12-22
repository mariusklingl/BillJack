import { describe, expect, it } from 'vitest';
import { isIsoDate } from './iso-date.ts';

describe('isIsoDate', () => {
  it('accepts real calendar dates', () => {
    expect(isIsoDate('2027-06-14')).toBe(true);
    expect(isIsoDate('2028-02-29')).toBe(true); // leap year
    expect(isIsoDate('2000-02-29')).toBe(true); // divisible by 400
  });

  it('rejects dates that do not exist', () => {
    expect(isIsoDate('2027-02-29')).toBe(false);
    expect(isIsoDate('1900-02-29')).toBe(false); // divisible by 100, not by 400
    expect(isIsoDate('2027-04-31')).toBe(false);
    expect(isIsoDate('2027-13-01')).toBe(false);
    expect(isIsoDate('2027-00-10')).toBe(false);
  });

  it('rejects other formats', () => {
    expect(isIsoDate('14.06.2027')).toBe(false);
    expect(isIsoDate('2027-6-14')).toBe(false);
    expect(isIsoDate('2027-06-14T00:00:00Z')).toBe(false);
    expect(isIsoDate('')).toBe(false);
  });
});
