import { describe, expect, it } from 'vitest';
import { draftReceipt } from './receipts-test-kit.tsx';
import {
  contentOf,
  emptyItem,
  formOfReceipt,
  parseTags,
  reverseChargeDay,
} from './editor-state.ts';

describe('editor state', () => {
  it('reads a receipt into a form and back into the same content', () => {
    const { content, errors } = contentOf(formOfReceipt(draftReceipt));
    expect(errors).toEqual({});
    expect(content.counterpartyName).toBe('Papierhaus Nord');
    expect(content.items[0]?.amountCents).toBe(4990);
  });

  it('R-BEL-09: a day and a period never go out together', () => {
    const form = { ...formOfReceipt(draftReceipt), serviceKind: 'period' as const };
    const { content } = contentOf({
      ...form,
      serviceDate: '2027-06-10',
      servicePeriodStart: '2027-06-01',
      servicePeriodEnd: '2027-06-30',
    });
    expect(content.serviceDate).toBeNull();
    expect(content.servicePeriodStart).toBe('2027-06-01');
  });

  it('R-BEL-06: a bank payment sends no day of payment', () => {
    const { content } = contentOf({
      ...formOfReceipt(draftReceipt),
      paymentMethod: 'bank',
      paidOn: '2027-06-11',
    });
    expect(content.paidOn).toBeNull();
  });

  it('R-KU-09: an income is never reverse charge', () => {
    const { content } = contentOf({
      ...formOfReceipt(draftReceipt),
      direction: 'income',
      reverseCharge: 'eu',
    });
    expect(content.reverseCharge).toBe('none');
  });

  it('flags a period that ends before it starts and a stated tax above the amount', () => {
    const form = {
      ...formOfReceipt(draftReceipt),
      serviceKind: 'period' as const,
      servicePeriodStart: '2027-06-10',
      servicePeriodEnd: '2027-06-01',
      items: [emptyItem({ amountCents: 1000, taxCents: 2000 })],
    };
    const { errors } = contentOf(form);
    expect(Object.keys(errors)).toEqual(
      expect.arrayContaining(['servicePeriodEnd', 'items.0.statedTax.cents']),
    );
  });

  it('takes the quarter day from the day of service or the end of the period', () => {
    expect(reverseChargeDay(contentOf(formOfReceipt(draftReceipt)).content)).toBe('2027-06-10');
  });

  it('parses tags: trimmed, no empty ones, no repeats', () => {
    expect(parseTags(' a, b ,, A ,c')).toEqual(['a', 'b', 'c']);
  });
});
