import { describe, expect, it } from 'vitest';
import { tenDayRule, type TenDayRuleInput } from './ten-day-rule.ts';

const rent = (overrides: Partial<TenDayRuleInput> = {}): TenDayRuleInput => ({
  paidOn: '2027-12-28',
  isRecurring: true,
  dueDate: '2028-01-03',
  serviceDate: null,
  servicePeriodStart: '2028-01-01',
  servicePeriodEnd: '2028-01-31',
  ...overrides,
});

describe('R-EUR-06: ten-day rule', () => {
  it('R-EUR-06: rent for January, paid and due around the turn of the year, counts in January', () => {
    expect(tenDayRule(rent())).toEqual({ recognizedOn: '2028-01-01', reason: 'ten_day_rule' });
  });

  it('R-EUR-06: a December subscription paid on 5 January counts on 31 December', () => {
    expect(
      tenDayRule(
        rent({
          paidOn: '2028-01-05',
          dueDate: '2027-12-30',
          servicePeriodStart: '2027-12-01',
          servicePeriodEnd: '2027-12-31',
        }),
      ),
    ).toEqual({ recognizedOn: '2027-12-31', reason: 'ten_day_rule' });
  });

  it('R-EUR-06: the window is 22.12. to 10.01., both inclusive', () => {
    expect(tenDayRule(rent({ paidOn: '2027-12-22', dueDate: '2027-12-22' }))).not.toBeNull();
    expect(tenDayRule(rent({ paidOn: '2027-12-21' }))).toBeNull();
    expect(
      tenDayRule(
        rent({
          paidOn: '2028-01-10',
          dueDate: '2028-01-10',
          servicePeriodStart: '2027-12-01',
          servicePeriodEnd: '2027-12-31',
        }),
      ),
    ).not.toBeNull();
    expect(
      tenDayRule(
        rent({
          paidOn: '2028-01-11',
          servicePeriodStart: '2027-12-01',
          servicePeriodEnd: '2027-12-31',
        }),
      ),
    ).toBeNull();
  });

  it('R-EUR-06: paid and due must both fall into the window', () => {
    expect(tenDayRule(rent({ dueDate: '2028-01-15' }))).toBeNull();
    expect(tenDayRule(rent({ dueDate: null }))).toBeNull();
  });

  it('R-EUR-06: nothing moves without "recurring", without a service or within the right year', () => {
    expect(tenDayRule(rent({ isRecurring: false }))).toBeNull();
    expect(tenDayRule(rent({ servicePeriodStart: null, servicePeriodEnd: null }))).toBeNull();
    expect(
      tenDayRule(rent({ servicePeriodStart: '2027-12-15', servicePeriodEnd: '2028-01-14' })),
    ).toBeNull();
    expect(
      tenDayRule(rent({ servicePeriodStart: '2027-12-01', servicePeriodEnd: '2027-12-31' })),
    ).toBeNull();
    expect(
      tenDayRule(
        rent({ servicePeriodStart: null, servicePeriodEnd: null, serviceDate: '2028-01-02' }),
      ),
    ).toEqual({ recognizedOn: '2028-01-01', reason: 'ten_day_rule' });
  });
});
