import { describe, expect, it } from 'vitest';
import {
  prepaymentDates,
  prepaymentReminder,
  prepaymentSchedule,
  reserveBalance,
  reserveTarget,
} from './reserve.ts';

describe('reserveTarget', () => {
  it('R-RES-01: profit × rate, the rate in hundredths of a percent', () => {
    expect(reserveTarget(4_000_000, 3000)).toBe(1_200_000);
    expect(reserveTarget(4_000_000, 2550)).toBe(1_020_000);
    expect(reserveTarget(1, 10_000)).toBe(1);
  });

  it('R-RES-01: rounds half up to the cent, in integers', () => {
    // 12.345 € × 33,33 % = 4.114,5885 € → 4.114,59 €
    expect(reserveTarget(1_234_500, 3333)).toBe(411_459);
    // 0,05 € × 30 % = 0,015 € → 0,02 €
    expect(reserveTarget(5, 3000)).toBe(2);
    // 0,01 € × 49,99 % = 0,004999 € → 0,00 €
    expect(reserveTarget(1, 4999)).toBe(0);
    // 0,01 € × 50 % = 0,005 € → 0,01 €
    expect(reserveTarget(1, 5000)).toBe(1);
  });

  it('R-RES-01: no reserve for a profit of 0 or a loss', () => {
    expect(reserveTarget(0, 3000)).toBe(0);
    expect(reserveTarget(-2_500_000, 3000)).toBe(0);
  });

  it('R-RES-01: a rate of 0 gives 0', () => {
    expect(reserveTarget(4_000_000, 0)).toBe(0);
  });

  it('R-RES-01: stays exact for large profits', () => {
    expect(reserveTarget(900_719_925_474_099, 3333)).toBe(300_209_951_160_517);
  });

  it('R-RES-01: refuses a rate outside 0–100 % and amounts that are no integer cents', () => {
    expect(() => reserveTarget(100, -1)).toThrow(RangeError);
    expect(() => reserveTarget(100, 10_001)).toThrow(RangeError);
    expect(() => reserveTarget(100, 12.5)).toThrow(RangeError);
    expect(() => reserveTarget(1.5, 3000)).toThrow(RangeError);
  });
});

describe('reserveBalance', () => {
  it('R-RES-01: open = target − paid, never below 0', () => {
    expect(reserveBalance(1_200_000, 300_000)).toEqual({ openCents: 900_000, overpaidCents: 0 });
    expect(reserveBalance(1_200_000, 1_200_000)).toEqual({ openCents: 0, overpaidCents: 0 });
  });

  it('R-RES-01: a payment beyond the target shows as overpaid', () => {
    expect(reserveBalance(1_000_000, 1_250_000)).toEqual({ openCents: 0, overpaidCents: 250_000 });
    expect(reserveBalance(0, 120_000)).toEqual({ openCents: 0, overpaidCents: 120_000 });
  });
});

describe('prepaymentDates', () => {
  it('R-FRIST-02: 10 March, June, September and December (§ 37 Abs. 1 EStG)', () => {
    expect(prepaymentDates(2027)).toEqual([
      { quarter: 1, nominalDate: '2027-03-10', dueDate: '2027-03-10' },
      { quarter: 2, nominalDate: '2027-06-10', dueDate: '2027-06-10' },
      { quarter: 3, nominalDate: '2027-09-10', dueDate: '2027-09-10' },
      { quarter: 4, nominalDate: '2027-12-10', dueDate: '2027-12-10' },
    ]);
  });

  it('R-FRIST-02: a Saturday or Sunday moves the date to the Monday', () => {
    expect(prepaymentDates(2028).map((date) => date.dueDate)).toEqual([
      '2028-03-10',
      '2028-06-12', // Saturday 10.06.
      '2028-09-11', // Sunday 10.09.
      '2028-12-11', // Sunday 10.12.
    ]);
    expect(prepaymentDates(2029)[0]?.dueDate).toBe('2029-03-12'); // Saturday 10.03.
  });

  it('R-FRIST-02: a nationwide holiday moves the date to the next working day', () => {
    // Whit Monday 2030 is the 10th of June.
    expect(prepaymentDates(2030)[1]).toEqual({
      quarter: 2,
      nominalDate: '2030-06-10',
      dueDate: '2030-06-11',
    });
  });
});

describe('prepaymentSchedule', () => {
  const amounts = [120_000, 120_000, 120_000, 120_000] as const;

  it('R-FRIST-02: no payment – nothing paid, amounts add up', () => {
    const schedule = prepaymentSchedule({ year: 2027, amountsCents: amounts, paidCents: 0 });
    expect(schedule.map((quarter) => [quarter.cumulativeCents, quarter.paid])).toEqual([
      [120_000, false],
      [240_000, false],
      [360_000, false],
      [480_000, false],
    ]);
    expect(schedule[1]).toMatchObject({ quarter: 2, dueDate: '2027-06-10', amountCents: 120_000 });
  });

  it('R-FRIST-02: partial payments – a quarter is paid once the sum up to it is reached', () => {
    const paid = (paidCents: number) =>
      prepaymentSchedule({ year: 2027, amountsCents: amounts, paidCents }).map((q) => q.paid);
    expect(paid(119_999)).toEqual([false, false, false, false]);
    expect(paid(120_000)).toEqual([true, false, false, false]);
    expect(paid(200_000)).toEqual([true, false, false, false]);
    expect(paid(240_000)).toEqual([true, true, false, false]);
    expect(paid(480_000)).toEqual([true, true, true, true]);
  });

  it('R-FRIST-02: an overpayment pays later quarters too', () => {
    const schedule = prepaymentSchedule({ year: 2027, amountsCents: amounts, paidCents: 600_000 });
    expect(schedule.every((quarter) => quarter.paid)).toBe(true);
  });

  it('R-FRIST-02: a quarter with 0 € is paid as soon as the ones before are', () => {
    const schedule = prepaymentSchedule({
      year: 2027,
      amountsCents: [0, 0, 150_000, 150_000],
      paidCents: 0,
    });
    expect(schedule.map((quarter) => quarter.paid)).toEqual([true, true, false, false]);
  });

  it('R-FRIST-02: uses the dates of its own year (turn of the year)', () => {
    const schedule = prepaymentSchedule({ year: 2028, amountsCents: amounts, paidCents: 0 });
    expect(schedule.map((quarter) => quarter.dueDate)).toEqual([
      '2028-03-10',
      '2028-06-12',
      '2028-09-11',
      '2028-12-11',
    ]);
  });
});

describe('prepaymentReminder', () => {
  it('R-FRIST-02: nothing earlier than 14 days before the date', () => {
    expect(prepaymentReminder('2027-05-26', '2027-06-10')).toBeNull();
  });

  it('R-FRIST-02: info from 14 days, warning from 3 days, urgent after the date', () => {
    expect(prepaymentReminder('2027-05-27', '2027-06-10')).toBe('info');
    expect(prepaymentReminder('2027-06-06', '2027-06-10')).toBe('info');
    expect(prepaymentReminder('2027-06-07', '2027-06-10')).toBe('warning');
    expect(prepaymentReminder('2027-06-10', '2027-06-10')).toBe('warning');
    expect(prepaymentReminder('2027-06-11', '2027-06-10')).toBe('urgent');
  });

  it('R-FRIST-02: counts days across the turn of the year', () => {
    expect(prepaymentReminder('2027-12-31', '2027-12-10')).toBe('urgent');
    expect(prepaymentReminder('2028-12-01', '2028-12-11')).toBe('info');
  });
});
