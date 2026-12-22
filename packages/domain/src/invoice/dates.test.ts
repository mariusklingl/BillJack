import { describe, expect, it } from 'vitest';
import { dueDate, germanDate, invoiceStatus, isOverdue, retainUntil } from './dates.ts';

describe('invoice dates and status', () => {
  it('R-RE-06: due date = invoice date + payment term, across months and leap days', () => {
    expect(dueDate('2027-06-14', 14)).toBe('2027-06-28');
    expect(dueDate('2027-12-20', 14)).toBe('2028-01-03');
    expect(dueDate('2028-02-15', 14)).toBe('2028-02-29');
    expect(dueDate('2027-06-14', 0)).toBe('2027-06-14');
    expect(dueDate(null, 14)).toBeNull();
    expect(dueDate('2027-06-14', null)).toBeNull();
  });

  it('R-RE-06: overdue is derived – an open amount and a due date before today', () => {
    expect(isOverdue({ openCents: 100, dueDate: '2027-06-28', today: '2027-06-29' })).toBe(true);
    expect(isOverdue({ openCents: 100, dueDate: '2027-06-28', today: '2027-06-28' })).toBe(false);
    expect(isOverdue({ openCents: 0, dueDate: '2027-06-28', today: '2027-07-01' })).toBe(false);
    expect(isOverdue({ openCents: 100, dueDate: null, today: '2027-07-01' })).toBe(false);
  });

  it('R-RE-07: status from gross and open amount', () => {
    expect(invoiceStatus({ grossCents: 1000, openCents: 1000, cancelled: false })).toBe('open');
    expect(invoiceStatus({ grossCents: 1000, openCents: 400, cancelled: false })).toBe(
      'partially_paid',
    );
    expect(invoiceStatus({ grossCents: 1000, openCents: 0, cancelled: false })).toBe('paid');
    expect(invoiceStatus({ grossCents: 1000, openCents: 1000, cancelled: true })).toBe('cancelled');
  });

  it('R-GOBD-04: kept until the end of the eighth year after finalizing', () => {
    expect(retainUntil('2027-06-14')).toBe('2035-12-31');
    expect(retainUntil('2027-12-31')).toBe('2035-12-31');
    expect(retainUntil('2028-01-01')).toBe('2036-12-31');
  });

  it('writes German dates', () => {
    expect(germanDate('2027-06-01')).toBe('01.06.2027');
  });
});
