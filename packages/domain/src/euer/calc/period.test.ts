import { describe, expect, it } from 'vitest';
import {
  euerFilingDeadline,
  nationwideHolidays,
  nextWorkingDay,
  reportPeriodOf,
  reverseChargeDeadline,
  yearChangeWindow,
  yearClosableFrom,
} from './period.ts';

describe('report periods (RPT-01)', () => {
  it('a year, a quarter and a month as days', () => {
    expect(reportPeriodOf({ year: 2026 })).toEqual({
      kind: 'year',
      from: '2026-01-01',
      to: '2026-12-31',
    });
    expect(reportPeriodOf({ year: 2026, quarter: 4 })).toEqual({
      kind: 'quarter',
      from: '2026-10-01',
      to: '2026-12-31',
    });
    expect(reportPeriodOf({ year: 2028, month: 2 })).toEqual({
      kind: 'month',
      from: '2028-02-01',
      to: '2028-02-29',
    });
    expect(reportPeriodOf({ year: 2027, quarter: 1 }).to).toBe('2027-03-31');
  });

  it('R-EUR-06: the window of the ten-day rule spans the turn of the year', () => {
    expect(yearChangeWindow(2026)).toEqual({ from: '2026-12-22', to: '2027-01-10' });
  });
});

describe('deadlines (R-FRIST-01)', () => {
  it('R-FRIST-01: EÜR 2026 is due on Monday 02.08.2027, because 31.07.2027 is a Saturday', () => {
    expect(euerFilingDeadline(2026)).toEqual({ date: '2027-08-02', moved: true });
  });

  it('R-FRIST-01: on a working day the deadline stays 31 July', () => {
    expect(euerFilingDeadline(2025)).toEqual({ date: '2026-07-31', moved: false });
  });

  it('R-FRIST-01: public holidays move a deadline like a weekend', () => {
    // Easter 2020: Good Friday 10.04., Easter Monday 13.04.
    expect(nationwideHolidays(2020)).toContain('2020-04-10');
    expect(nationwideHolidays(2020)).toContain('2020-04-13');
    expect(nextWorkingDay('2020-04-10')).toBe('2020-04-14');
    expect(nextWorkingDay('2026-12-25')).toBe('2026-12-28');
  });

  it('R-KU-09: the § 13b return of a quarter is due on the 10th after it, or the next working day', () => {
    expect(reverseChargeDeadline('2027-Q1')).toBe('2027-04-12');
    expect(reverseChargeDeadline('2027-Q2')).toBe('2027-07-12');
    expect(reverseChargeDeadline('2026-Q4')).toBe('2027-01-11');
    expect(reverseChargeDeadline('2027-Q3')).toBe('2027-10-11');
    expect(() => reverseChargeDeadline('2027-Q5')).toThrow(RangeError);
  });
});

describe('closing after the window of the ten-day rule (R-EUR-06, R-EUR-07)', () => {
  it('R-EUR-06: a year closes on 11.01. of the next year at the earliest – the day after the window', () => {
    expect(yearClosableFrom(2026)).toBe('2027-01-11');
    expect(yearChangeWindow(2026).to < yearClosableFrom(2026)).toBe(true);
  });
});
