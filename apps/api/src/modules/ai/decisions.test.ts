// Filling a draft from an accepted receipt suggestion: only empty fields, items only into a draft
// without items, a total without items as one item. Everything invented.
import type { ReceiptDraftContent, ReceiptProposal } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { fillDraft } from './decisions.ts';

const OFFICE = '01939f6e-0000-7000-8000-00000000000a';
const CONTACT = '01939f6e-0000-7000-8000-0000000000c1';

const empty: ReceiptDraftContent = {
  direction: 'expense',
  number: null,
  receiptDate: null,
  contactId: null,
  counterpartyName: null,
  serviceDate: null,
  servicePeriodStart: null,
  servicePeriodEnd: null,
  dueDate: null,
  isRecurring: false,
  original: null,
  reverseCharge: 'none',
  paymentMethod: 'bank',
  paidOn: null,
  selfMade: null,
  tags: [],
  notes: null,
  items: [
    {
      categoryId: null,
      amountCents: null,
      description: null,
      privateSharePct: 0,
      details: {},
      statedTax: null,
    },
  ],
};

const proposal: ReceiptProposal = {
  kind: 'receipt',
  counterpartyName: 'Papierhaus Nord GmbH',
  contactId: CONTACT,
  number: 'R-2027-118',
  receiptDate: '2027-03-04',
  dueDate: null,
  serviceDate: '2027-03-01',
  grossCents: 5_950,
  original: null,
  categoryId: OFFICE,
  items: [],
};

describe('fillDraft', () => {
  it('fills an empty draft; a total becomes one item with the category', () => {
    expect(fillDraft(empty, proposal)).toEqual({
      ...empty,
      number: 'R-2027-118',
      receiptDate: '2027-03-04',
      serviceDate: '2027-03-01',
      contactId: CONTACT,
      counterpartyName: 'Papierhaus Nord GmbH',
      items: [
        {
          categoryId: OFFICE,
          amountCents: 5_950,
          description: null,
          privateSharePct: 0,
          details: {},
          statedTax: null,
        },
      ],
    });
  });

  it('keeps what was typed: fields, items and a service period', () => {
    const typed: ReceiptDraftContent = {
      ...empty,
      number: 'EIGENE-1',
      servicePeriodStart: '2027-02-01',
      servicePeriodEnd: '2027-02-28',
      items: [{ ...empty.items[0]!, amountCents: 100 }],
    };
    const filled = fillDraft(typed, proposal);
    expect(filled.number).toBe('EIGENE-1');
    expect(filled.serviceDate).toBeNull();
    expect(filled.items).toEqual(typed.items);
  });

  it('gives items without a category the category of the receipt', () => {
    const filled = fillDraft(empty, {
      ...proposal,
      items: [
        { description: 'Papier', amountCents: 4_760, categoryId: null },
        { description: 'Lizenz', amountCents: 1_190, categoryId: null },
      ],
    });
    expect(filled.items.map((item) => [item.amountCents, item.categoryId])).toEqual([
      [4_760, OFFICE],
      [1_190, OFFICE],
    ]);
  });

  it('leaves the items alone when the proposal has none and no total', () => {
    expect(fillDraft(empty, { ...proposal, grossCents: null, categoryId: null }).items).toEqual(
      empty.items,
    );
  });
});
