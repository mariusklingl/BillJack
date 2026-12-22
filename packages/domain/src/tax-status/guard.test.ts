import { describe, expect, it } from 'vitest';
import {
  assessSmallBusinessGuard,
  isFoundingYearIn,
  percentOf,
  priorYearOverLimit,
  projectTurnover,
  thresholdLevelOf,
  worseLevel,
} from './guard.ts';

const base = {
  year: 2027,
  today: '2027-07-02',
  previousYearTurnoverCents: 18_000_00,
  isFoundingYear: false,
} as const;

describe('thresholdLevelOf', () => {
  it('R-KU-04: warns from 80 % and 95 %, and above the limit', () => {
    const limit = 25_000_00;
    expect(thresholdLevelOf(19_999_99, limit)).toBe('ok');
    expect(thresholdLevelOf(20_000_00, limit)).toBe('near_80');
    expect(thresholdLevelOf(23_749_99, limit)).toBe('near_80');
    expect(thresholdLevelOf(23_750_00, limit)).toBe('near_95');
    expect(thresholdLevelOf(25_000_00, limit)).toBe('near_95');
    expect(thresholdLevelOf(25_000_01, limit)).toBe('exceeded');
  });

  it('worseLevel keeps the more severe level', () => {
    expect(worseLevel('ok', 'near_95')).toBe('near_95');
    expect(worseLevel('exceeded', 'near_80')).toBe('exceeded');
  });
});

describe('percentOf', () => {
  it('rounds down to whole percent and is never negative', () => {
    expect(percentOf(8_333_33, 25_000_00)).toBe(33);
    expect(percentOf(25_000_00, 25_000_00)).toBe(100);
    expect(percentOf(-5_00, 25_000_00)).toBe(0);
  });
});

describe('projectTurnover', () => {
  it('R-KU-04: scales the turnover so far to the days of the year, rounded half up', () => {
    // 2 July 2027 is day 183 of 365.
    expect(projectTurnover({ year: 2027, today: '2027-07-02', turnoverCents: 10_000_00 })).toBe(
      19_945_36,
    );
  });

  it('is exact at the end of the year and in a leap year', () => {
    expect(projectTurnover({ year: 2027, today: '2027-12-31', turnoverCents: 7_777_77 })).toBe(
      7_777_77,
    );
    // 31 December 2028 is day 366 of 366; 1 January is day 1 → the whole year in one day.
    expect(projectTurnover({ year: 2028, today: '2028-01-01', turnoverCents: 100 })).toBe(36_600);
  });

  it('has no projection for another year than the running one', () => {
    expect(
      projectTurnover({ year: 2026, today: '2027-07-02', turnoverCents: 10_000_00 }),
    ).toBeNull();
  });
});

describe('assessSmallBusinessGuard', () => {
  it('R-KU-04: measures against 25.000 € and 100.000 € and takes the highest level', () => {
    const guard = assessSmallBusinessGuard({ ...base, turnoverCents: 21_000_00 });
    expect(guard.gauges.map((g) => [g.kind, g.limitCents, g.percent, g.level])).toEqual([
      ['next_year', 25_000_00, 84, 'near_80'],
      ['current_year', 100_000_00, 21, 'ok'],
    ]);
    expect(guard.level).toBe('near_80');
    expect(guard.previousYearOverLimit).toBe(false);
  });

  it('R-KU-04: warns at 95 % and when the limit is passed', () => {
    expect(assessSmallBusinessGuard({ ...base, turnoverCents: 24_000_00 }).level).toBe('near_95');
    expect(assessSmallBusinessGuard({ ...base, turnoverCents: 25_000_01 }).level).toBe('exceeded');
  });

  it('R-KU-04: the founding year has the lower limit only', () => {
    const guard = assessSmallBusinessGuard({
      ...base,
      isFoundingYear: true,
      turnoverCents: 20_000_00,
    });
    expect(guard.gauges).toHaveLength(1);
    expect(guard.gauges[0]).toMatchObject({ kind: 'current_year', limitCents: 25_000_00 });
    expect(guard.level).toBe('near_80');
  });

  it('R-KU-04: a previous year above 25.000 € is flagged', () => {
    const guard = assessSmallBusinessGuard({
      ...base,
      previousYearTurnoverCents: 25_000_01,
      turnoverCents: 0,
    });
    expect(guard.previousYearOverLimit).toBe(true);
  });

  it('R-KU-04: the projection is a forecast and does not raise the level', () => {
    const guard = assessSmallBusinessGuard({ ...base, turnoverCents: 15_000_00 });
    const next = guard.gauges[0];
    expect(next?.level).toBe('ok');
    expect(next?.projectedCents).toBe(29_918_03);
    expect(next?.projectedLevel).toBe('exceeded');
    expect(guard.level).toBe('ok');
  });
});

describe('isFoundingYearIn', () => {
  const founded = { isFoundingYear: true, validFrom: '2026-03-01' } as const;

  it('R-KU-04: the founding year is the calendar year the marked entry starts in – and no other', () => {
    expect(isFoundingYearIn(founded, 2026)).toBe(true);
    // Founded 01.03.2026, invoice of 05.03.2027: the same entry still applies, 2027 is no founding year.
    expect(isFoundingYearIn(founded, 2027)).toBe(false);
    expect(isFoundingYearIn(founded, 2025)).toBe(false);
  });

  it('R-KU-04: an entry not marked as founding year never is one; no entry neither', () => {
    expect(isFoundingYearIn({ isFoundingYear: false, validFrom: '2026-03-01' }, 2026)).toBe(false);
    expect(isFoundingYearIn(null, 2026)).toBe(false);
  });
});

describe('priorYearOverLimit', () => {
  it('R-KU-04: above 25.000 € in the year before, not at 25.000 € exactly', () => {
    expect(priorYearOverLimit(25_000_00)).toBe(false);
    expect(priorYearOverLimit(25_000_01)).toBe(true);
  });
});
