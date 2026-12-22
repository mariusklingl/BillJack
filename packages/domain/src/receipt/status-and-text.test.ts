import { describe, expect, it } from 'vitest';
import { isOverdue, retainUntil } from '../invoice/dates.ts';
import { receiptSearchText } from './search-text.ts';
import { receiptStatus } from './status.ts';

describe('receipt status and search text', () => {
  it('R-RE-07: the status follows the open amount; cancelled stays cancelled', () => {
    expect(receiptStatus({ grossCents: 1000, openCents: 1000, cancelled: false })).toBe('open');
    expect(receiptStatus({ grossCents: 1000, openCents: 250, cancelled: false })).toBe(
      'partially_paid',
    );
    expect(receiptStatus({ grossCents: 1000, openCents: 0, cancelled: false })).toBe('paid');
    expect(receiptStatus({ grossCents: 1000, openCents: 1000, cancelled: true })).toBe('cancelled');
  });

  it('R-BEL-09: overdue is derived from the due date (the function of the invoices)', () => {
    expect(isOverdue({ openCents: 500, dueDate: '2027-03-04', today: '2027-03-05' })).toBe(true);
    expect(isOverdue({ openCents: 0, dueDate: '2027-03-04', today: '2027-03-05' })).toBe(false);
  });

  it('R-GOBD-04: a receipt is kept until the end of the eighth year (the date function of the invoices)', () => {
    expect(retainUntil('2027-03-05')).toBe('2035-12-31');
  });

  it('RCP-02: the search text joins number, other side, notes, tags and descriptions in lower case', () => {
    expect(
      receiptSearchText({
        number: 'RE-2027/118',
        counterpartyName: 'Papierhaus Nord',
        notes: null,
        tags: ['Büro', 'Q1'],
        itemDescriptions: ['Druckerpapier A4', null, '  '],
      }),
    ).toBe('re-2027/118 papierhaus nord büro q1 druckerpapier a4');
    expect(
      receiptSearchText({
        number: null,
        counterpartyName: null,
        notes: null,
        tags: [],
        itemDescriptions: [],
      }),
    ).toBe('');
  });
});
