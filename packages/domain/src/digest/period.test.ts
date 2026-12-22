import { describe, expect, it } from 'vitest';
import {
  digestPeriodKey,
  firstWorkingDayOfMonth,
  isDigestDue,
  isoWeekday,
  isoWeekKey,
  monthKey,
} from './period.ts';

describe('isoWeekKey (the period of a weekly brief)', () => {
  it('names the ISO week with two digits', () => {
    expect(isoWeekKey('2027-06-07')).toBe('2027-W23');
    expect(isoWeekKey('2027-03-05')).toBe('2027-W09');
  });

  it('treats the first days of January as week 53 of the old year when the week began in it', () => {
    expect(isoWeekKey('2026-12-28')).toBe('2026-W53');
    expect(isoWeekKey('2026-12-31')).toBe('2026-W53');
    expect(isoWeekKey('2027-01-01')).toBe('2026-W53');
    expect(isoWeekKey('2021-01-03')).toBe('2020-W53');
    expect(isoWeekKey('2027-01-04')).toBe('2027-W01');
  });

  it('treats the last days of December as week 01 of the new year when its Thursday lies there', () => {
    expect(isoWeekKey('2024-12-30')).toBe('2025-W01');
    expect(isoWeekKey('2029-12-31')).toBe('2030-W01');
    expect(isoWeekKey('2027-12-31')).toBe('2027-W52');
  });

  it('gives all seven days of a week the same key', () => {
    const days = [
      '2027-06-07',
      '2027-06-08',
      '2027-06-09',
      '2027-06-10',
      '2027-06-11',
      '2027-06-12',
      '2027-06-13',
    ];
    expect(new Set(days.map(isoWeekKey))).toEqual(new Set(['2027-W23']));
  });
});

describe('isoWeekday', () => {
  it('counts Monday as 1 and Sunday as 7', () => {
    expect(isoWeekday('2027-06-07')).toBe(1);
    expect(isoWeekday('2027-06-12')).toBe(6);
    expect(isoWeekday('2027-06-13')).toBe(7);
  });
});

describe('digestPeriodKey', () => {
  it('is the ISO week for weekly and the month for monthly', () => {
    expect(digestPeriodKey('weekly', '2027-06-09')).toBe('2027-W23');
    expect(digestPeriodKey('monthly', '2027-06-09')).toBe('2027-06');
    expect(monthKey('2027-06-09')).toBe('2027-06');
  });
});

describe('firstWorkingDayOfMonth', () => {
  it('is the 1st when it is a working day', () => {
    expect(firstWorkingDayOfMonth('2027-02')).toBe('2027-02-01');
    expect(firstWorkingDayOfMonth('2027-04')).toBe('2027-04-01');
    expect(firstWorkingDayOfMonth('2027-10')).toBe('2027-10-01');
  });

  it('skips a weekend', () => {
    expect(firstWorkingDayOfMonth('2026-08')).toBe('2026-08-03');
  });

  it('skips a public holiday – also one that falls on the 1st of the month', () => {
    // 1 January 2027 is a Friday and New Year: the next working day is Monday the 4th.
    expect(firstWorkingDayOfMonth('2027-01')).toBe('2027-01-04');
    // 1 May 2027 is a Saturday and Labour Day: Monday the 3rd.
    expect(firstWorkingDayOfMonth('2027-05')).toBe('2027-05-03');
    // 1 May 2028 is a Monday and Labour Day: Tuesday the 2nd.
    expect(firstWorkingDayOfMonth('2028-05')).toBe('2028-05-02');
    // 1 January 2028 is a Saturday and New Year: Monday the 3rd.
    expect(firstWorkingDayOfMonth('2028-01')).toBe('2028-01-03');
  });
});

describe('isDigestDue', () => {
  it('weekly: only on the chosen weekday', () => {
    const monday = { cadence: 'weekly', weekday: 1 } as const;
    expect(isDigestDue(monday, '2027-06-07')).toBe(true);
    expect(isDigestDue(monday, '2027-06-08')).toBe(false);
    expect(isDigestDue({ cadence: 'weekly', weekday: 7 }, '2027-06-13')).toBe(true);
    expect(isDigestDue({ cadence: 'weekly', weekday: 5 }, '2027-06-11')).toBe(true);
  });

  it('weekly: a public holiday does not move the brief', () => {
    // Easter Monday 2027 is 29 March.
    expect(isDigestDue({ cadence: 'weekly', weekday: 1 }, '2027-03-29')).toBe(true);
  });

  it('monthly: only on the first working day of the month, whatever weekday is stored', () => {
    const monthly = { cadence: 'monthly', weekday: 3 } as const;
    expect(isDigestDue(monthly, '2027-01-04')).toBe(true);
    expect(isDigestDue(monthly, '2027-01-01')).toBe(false);
    expect(isDigestDue(monthly, '2027-01-05')).toBe(false);
    expect(isDigestDue(monthly, '2027-05-03')).toBe(true);
    expect(isDigestDue(monthly, '2027-02-01')).toBe(true);
  });

  it('is due on exactly one day of a month when monthly', () => {
    const days = Array.from({ length: 31 }, (_, i) => `2027-01-${String(i + 1).padStart(2, '0')}`);
    expect(days.filter((day) => isDigestDue({ cadence: 'monthly', weekday: 1 }, day))).toEqual([
      '2027-01-04',
    ]);
  });
});
