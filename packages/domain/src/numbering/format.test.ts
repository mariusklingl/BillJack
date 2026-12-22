import { describe, expect, it } from 'vitest';
import { formatNumber, validateNumberFormat } from './format.ts';

describe('number formats', () => {
  it.each([
    ['RE-%NUMBER', 682, '2027-03-05', 'RE-682'],
    ['RE-%YYYY-%NUMBER', 682, '2027-03-05', 'RE-2027-682'],
    ['%YY%MM%DD-%NUMBER', 7, '2027-03-05', '270305-7'],
    ['%D.%M.%YYYY/%NUMBER', 12, '2027-03-05', '5.3.2027/12'],
    ['%DD.%MM./%NUMBER', 12, '2027-11-25', '25.11./12'],
    ['GU-%NUMBER', 1000, '2027-12-31', 'GU-1000'],
    ['%NUMBER', 454, '2028-01-01', '454'],
  ])('R-NUM-03: %s with %i on %s → %s', (format, value, date, expected) => {
    expect(formatNumber(format, value, date)).toBe(expected);
  });

  it('R-NUM-03: the counter does not reset at the turn of the year', () => {
    expect(formatNumber('RE-%YYYY-%NUMBER', 683, '2028-01-01')).toBe('RE-2028-683');
  });

  it.each([
    ['', 'EMPTY'],
    ['RE-%YYYY', 'NUMBER_MISSING'],
    ['%NUMBER-%NUMBER', 'NUMBER_REPEATED'],
    ['RE-%NUMBER-%X', 'UNKNOWN_VARIABLE'],
    ['100%-%NUMBER', 'UNKNOWN_VARIABLE'],
    ['RE\n%NUMBER', 'CONTROL_CHARACTER'],
    [`${'x'.repeat(60)}%NUMBER`, 'TOO_LONG'],
  ])('R-NUM-03: rejects %j (%s)', (format, problem) => {
    expect(validateNumberFormat(format)).toBe(problem);
    expect(() => formatNumber(format, 1, '2027-01-01')).toThrow(RangeError);
  });

  it('rejects numbers below 1 and invalid dates', () => {
    expect(() => formatNumber('%NUMBER', 0, '2027-01-01')).toThrow(RangeError);
    expect(() => formatNumber('%NUMBER', 1, '2027-02-30')).toThrow(RangeError);
  });
});
