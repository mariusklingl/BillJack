import { receiptDraftContentSchema } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { draftFromTransaction } from './from-transaction.ts';

const line = {
  amountCents: -4990,
  openCents: 4990,
  bookingDate: '2027-03-02',
  counterpartyName: 'Muster Hosting GmbH',
  original: null,
};

describe('draftFromTransaction', () => {
  it('RCP-09: money out → an expense with the other side, the day and one item over the open amount', () => {
    const draft = draftFromTransaction(line);
    expect(draft).toMatchObject({
      direction: 'expense',
      receiptDate: '2027-03-02',
      counterpartyName: 'Muster Hosting GmbH',
      paymentMethod: 'bank',
      paidOn: null,
      original: null,
      items: [{ categoryId: null, amountCents: 4990 }],
    });
    // The result is a valid content of the contract.
    expect(receiptDraftContentSchema.safeParse(draft).success).toBe(true);
  });

  it('RCP-09: money in → an income; a partly allocated line only carries what is left', () => {
    const draft = draftFromTransaction({ ...line, amountCents: 12000, openCents: 7000 });
    expect(draft.direction).toBe('income');
    expect(draft.items[0]?.amountCents).toBe(7000);
  });

  it('RCP-09/R-BEL-05: a foreign-currency line keeps its original amount while nothing is allocated', () => {
    const original = { amountCents: 5400, currency: 'USD', exchangeRate: '1.0843' };
    expect(draftFromTransaction({ ...line, original }).original).toEqual({
      amountCents: 5400,
      currency: 'USD',
    });
    expect(draftFromTransaction({ ...line, openCents: 1000, original }).original).toBeNull();
  });
});
