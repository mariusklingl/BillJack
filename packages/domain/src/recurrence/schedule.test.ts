import { describe, expect, it } from 'vitest';
import {
  addMonthsClamped,
  dateAfter,
  dueRuns,
  firstDateOnOrAfter,
  monthlyValueCents,
  isBilledAlready,
  nextRunFrom,
  occurrenceDate,
  servicePeriodOf,
  upcomingOccurrences,
  type Schedule,
} from './schedule.ts';

const monthly = (startDate: string, overrides: Partial<Schedule> = {}): Schedule => ({
  intervalCount: 1,
  intervalUnit: 'month',
  startDate,
  endDate: null,
  servicePeriodRule: 'calendar_month',
  ...overrides,
});

const dates = (schedule: Schedule, count: number) =>
  Array.from({ length: count }, (_, index) => occurrenceDate(schedule, index));

describe('R-ABO-01: dates keep the day of the start date', () => {
  it.each([
    // start, interval, expected first dates
    ['2027-01-31', 'month', 1, ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']],
    ['2028-01-31', 'month', 1, ['2028-01-31', '2028-02-29', '2028-03-31', '2028-04-30']],
    ['2027-01-30', 'month', 1, ['2027-01-30', '2027-02-28', '2027-03-30']],
    ['2027-06-10', 'month', 1, ['2027-06-10', '2027-07-10', '2027-08-10']],
    ['2027-11-30', 'month', 3, ['2027-11-30', '2028-02-29', '2028-05-30', '2028-08-30']],
    ['2027-08-31', 'month', 6, ['2027-08-31', '2028-02-29', '2028-08-31', '2029-02-28']],
    [
      '2028-02-29',
      'year',
      1,
      ['2028-02-29', '2029-02-28', '2030-02-28', '2031-02-28', '2032-02-29'],
    ],
    ['2027-12-15', 'year', 2, ['2027-12-15', '2029-12-15', '2031-12-15']],
    ['2027-01-04', 'week', 2, ['2027-01-04', '2027-01-18', '2027-02-01']],
    ['2027-12-30', 'day', 10, ['2027-12-30', '2028-01-09', '2028-01-19']],
  ] as const)('%s every %s × %s', (startDate, unit, count, expected) => {
    const schedule = monthly(startDate, {
      intervalUnit: unit,
      intervalCount: count,
      servicePeriodRule: 'run_to_next',
    });
    expect(dates(schedule, expected.length)).toEqual(expected);
  });

  it('31.01. → 28.02. → 31.03.: never drifts to the 28th', () => {
    const schedule = monthly('2027-01-31');
    expect(dateAfter(schedule, '2027-01-31')).toBe('2027-02-28');
    expect(dateAfter(schedule, '2027-02-28')).toBe('2027-03-31');
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
  });

  it('finds the first date on or after any day, also far from the start', () => {
    const schedule = monthly('2027-01-31');
    expect(firstDateOnOrAfter(schedule, '2020-01-01')).toBe('2027-01-31');
    expect(firstDateOnOrAfter(schedule, '2027-02-01')).toBe('2027-02-28');
    expect(firstDateOnOrAfter(schedule, '2027-02-28')).toBe('2027-02-28');
    expect(firstDateOnOrAfter(schedule, '2027-03-01')).toBe('2027-03-31');
    expect(firstDateOnOrAfter(schedule, '2037-02-27')).toBe('2037-02-28');
    const daily = monthly('2027-01-01', {
      intervalUnit: 'day',
      intervalCount: 3,
      servicePeriodRule: 'none',
    });
    expect(firstDateOnOrAfter(daily, '2027-01-05')).toBe('2027-01-07');
  });

  it('R-ABO-08: no date after the end date', () => {
    const schedule = monthly('2027-01-31', { endDate: '2027-03-30' });
    expect(dateAfter(schedule, '2027-01-31')).toBe('2027-02-28');
    expect(dateAfter(schedule, '2027-02-28')).toBeNull();
    expect(firstDateOnOrAfter(schedule, '2027-03-01')).toBeNull();
  });
});

describe('R-ABO-02: service period', () => {
  it('calendar_month (default): the month of the run', () => {
    expect(servicePeriodOf(monthly('2027-07-07'), '2027-07-07')).toEqual({
      start: '2027-07-01',
      end: '2027-07-31',
    });
    expect(servicePeriodOf(monthly('2028-01-31'), '2028-02-29')).toEqual({
      start: '2028-02-01',
      end: '2028-02-29',
    });
  });

  it('calendar_month: the months of a quarter, half year and year', () => {
    const quarter = monthly('2027-07-07', { intervalCount: 3 });
    expect(servicePeriodOf(quarter, '2027-07-07')).toEqual({
      start: '2027-07-01',
      end: '2027-09-30',
    });
    const half = monthly('2027-11-15', { intervalCount: 6 });
    expect(servicePeriodOf(half, '2027-11-15')).toEqual({ start: '2027-11-01', end: '2028-04-30' });
    const year = monthly('2027-01-10', { intervalUnit: 'year' });
    expect(servicePeriodOf(year, '2028-01-10')).toEqual({ start: '2028-01-01', end: '2028-12-31' });
  });

  it('previous_month: the months right before the run', () => {
    const schedule = monthly('2027-01-05', { servicePeriodRule: 'previous_month' });
    expect(servicePeriodOf(schedule, '2027-03-05')).toEqual({
      start: '2027-02-01',
      end: '2027-02-28',
    });
    expect(servicePeriodOf(schedule, '2028-01-05')).toEqual({
      start: '2027-12-01',
      end: '2027-12-31',
    });
    const quarter = monthly('2027-04-01', {
      intervalCount: 3,
      servicePeriodRule: 'previous_month',
    });
    expect(servicePeriodOf(quarter, '2027-04-01')).toEqual({
      start: '2027-01-01',
      end: '2027-03-31',
    });
  });

  it('run_to_next: start 10.06. monthly → 10.12.–09.01. (RE-681)', () => {
    const schedule = monthly('2027-06-10', { servicePeriodRule: 'run_to_next' });
    expect(servicePeriodOf(schedule, '2027-12-10')).toEqual({
      start: '2027-12-10',
      end: '2028-01-09',
    });
    const ultimo = monthly('2027-01-31', { servicePeriodRule: 'run_to_next' });
    expect(servicePeriodOf(ultimo, '2027-01-31')).toEqual({
      start: '2027-01-31',
      end: '2027-02-27',
    });
    expect(servicePeriodOf(ultimo, '2027-02-28')).toEqual({
      start: '2027-02-28',
      end: '2027-03-30',
    });
    const weekly = monthly('2027-01-04', {
      intervalUnit: 'week',
      servicePeriodRule: 'run_to_next',
    });
    expect(servicePeriodOf(weekly, '2027-01-11')).toEqual({
      start: '2027-01-11',
      end: '2027-01-17',
    });
  });

  it('run_to_next: the end date does not shorten the last period', () => {
    const schedule = monthly('2027-06-10', {
      servicePeriodRule: 'run_to_next',
      endDate: '2027-07-15',
    });
    expect(servicePeriodOf(schedule, '2027-07-10')).toEqual({
      start: '2027-07-10',
      end: '2027-08-09',
    });
  });

  it('none: no period', () => {
    expect(
      servicePeriodOf(monthly('2027-06-10', { servicePeriodRule: 'none' }), '2027-06-10'),
    ).toBeNull();
  });
});

describe('REC-07: preview of the coming dates', () => {
  it('lists six dates with their period from a day on', () => {
    const upcoming = upcomingOccurrences(monthly('2027-01-31'), '2027-03-01', 6);
    expect(upcoming.map((occurrence) => occurrence.date)).toEqual([
      '2027-03-31',
      '2027-04-30',
      '2027-05-31',
      '2027-06-30',
      '2027-07-31',
      '2027-08-31',
    ]);
    expect(upcoming[0]?.servicePeriod).toEqual({ start: '2027-03-01', end: '2027-03-31' });
  });

  it('stops at the end date', () => {
    const upcoming = upcomingOccurrences(
      monthly('2027-01-31', { endDate: '2027-04-30' }),
      '2027-01-01',
      6,
    );
    expect(upcoming.map((occurrence) => occurrence.date)).toEqual([
      '2027-01-31',
      '2027-02-28',
      '2027-03-31',
      '2027-04-30',
    ]);
  });
});

describe('R-ABO-06: missed dates are made up', () => {
  it('three days down: the date in between is due, the next one follows', () => {
    const schedule = monthly('2027-01-07');
    expect(dueRuns(schedule, '2027-03-07', '2027-03-09', 12)).toEqual({
      dates: ['2027-03-07'],
      next: '2027-04-07',
      backlog: false,
    });
  });

  it('nothing due before the date', () => {
    expect(dueRuns(monthly('2027-01-07'), '2027-03-07', '2027-03-06', 12)).toEqual({
      dates: [],
      next: '2027-03-07',
      backlog: false,
    });
  });

  it('at most twelve at once; the rest is reported as backlog', () => {
    const result = dueRuns(monthly('2025-01-31'), '2025-01-31', '2027-03-05', 12);
    expect(result.dates).toHaveLength(12);
    expect(result.dates[0]).toBe('2025-01-31');
    expect(result.dates[11]).toBe('2025-12-31');
    expect(result).toMatchObject({ next: '2026-01-31', backlog: true });
  });

  it('R-ABO-08: ends with the end date', () => {
    const schedule = monthly('2027-01-07', { endDate: '2027-03-07' });
    expect(dueRuns(schedule, '2027-02-07', '2027-05-01', 12)).toEqual({
      dates: ['2027-02-07', '2027-03-07'],
      next: null,
      backlog: false,
    });
  });
});

describe('where a schedule continues', () => {
  it('a new schedule never bills the past: the first date from today on', () => {
    expect(nextRunFrom(monthly('2027-01-31'), '2027-03-05', null)).toBe('2027-03-31');
    expect(nextRunFrom(monthly('2027-01-31'), '2027-01-31', null)).toBe('2027-01-31');
    expect(nextRunFrom(monthly('2027-06-10'), '2027-03-05', null)).toBe('2027-06-10');
  });

  it('after a run of today, tomorrow’s schedule starts after it', () => {
    expect(nextRunFrom(monthly('2027-01-31'), '2027-03-31', '2027-03-31')).toBe('2027-04-30');
    expect(nextRunFrom(monthly('2027-01-31'), '2027-03-05', '2027-02-28')).toBe('2027-03-31');
  });

  it('a resumed template does not bill the pause', () => {
    expect(nextRunFrom(monthly('2027-01-07'), '2027-06-20', '2027-02-07')).toBe('2027-07-07');
  });

  it('R-ABO-05: "calendar_month" → "previous_month" after March was billed continues with April', () => {
    // Run 15.03. billed 01.03.–31.03.; on 16.03. the rule changes. 15.04. would bill March again.
    const changed = monthly('2027-03-15', { servicePeriodRule: 'previous_month' });
    expect(nextRunFrom(changed, '2027-03-16', '2027-03-15')).toBe('2027-04-15');
    expect(nextRunFrom(changed, '2027-03-16', '2027-03-15', '2027-03-31')).toBe('2027-05-15');
    expect(servicePeriodOf(changed, '2027-05-15')).toEqual({
      start: '2027-04-01',
      end: '2027-04-30',
    });
  });

  it('R-ABO-05: a later start day does not bill the month of the last run again', () => {
    // 15th → 25th with "calendar_month": 25.03. would bill March a second time.
    const later = monthly('2027-01-25');
    expect(nextRunFrom(later, '2027-03-16', '2027-03-15', '2027-03-31')).toBe('2027-04-25');
  });

  it('R-ABO-05: nothing billed yet, or a period after the billed one, changes nothing', () => {
    expect(nextRunFrom(monthly('2027-03-15'), '2027-03-16', null, null)).toBe('2027-04-15');
    expect(nextRunFrom(monthly('2027-03-15'), '2027-03-16', '2027-03-15', '2027-03-31')).toBe(
      '2027-04-15',
    );
  });
});

describe('isBilledAlready', () => {
  it('R-ABO-05: compares the start of the service period, without a period the date', () => {
    const months = monthly('2027-01-15');
    expect(isBilledAlready(months, '2027-03-15', '2027-03-31')).toBe(true);
    expect(isBilledAlready(months, '2027-04-15', '2027-03-31')).toBe(false);
    expect(isBilledAlready(months, '2027-03-15', null)).toBe(false);
    const none = monthly('2027-01-15', { servicePeriodRule: 'none' });
    expect(isBilledAlready(none, '2027-03-15', '2027-03-31')).toBe(true);
    expect(isBilledAlready(none, '2027-04-15', '2027-03-31')).toBe(false);
  });
});

describe('monthly value (REC-01)', () => {
  it.each([
    [5999, 'month', 1, 5999],
    [17997, 'month', 3, 5999],
    [1000, 'month', 3, 333],
    [2000, 'month', 3, 667],
    [12000, 'year', 1, 1000],
    [1000, 'week', 1, 4333],
    [100, 'day', 1, 3042],
  ] as const)('%i cents every %s × %i → %i cents a month', (gross, unit, count, expected) => {
    expect(monthlyValueCents(gross, { intervalUnit: unit, intervalCount: count })).toBe(expected);
  });
});
