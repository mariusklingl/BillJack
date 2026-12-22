import { describe, expect, it } from 'vitest';
import { ReceiptFinalized } from './events/receipts.ts';
import {
  cancelReceiptRequestSchema,
  createReceiptDraftRequestSchema,
  receiptDraftContentSchema,
  receiptDraftItemSchema,
  receiptListQuerySchema,
  receiptOriginalAmountSchema,
} from './receipts.ts';

const ID = '01939f6e-0000-7000-8000-000000000001';

const content = {
  direction: 'expense',
  number: 'R-2027-118',
  receiptDate: '2027-03-04',
  contactId: null,
  counterpartyName: 'Papierhaus Nord',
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
  items: [{ categoryId: ID, amountCents: 2380, description: 'Druckerpapier' }],
};

describe('receipt draft', () => {
  it('R-BEL-01: the content carries no total – it is the sum of the items', () => {
    const parsed = receiptDraftContentSchema.parse({ ...content, grossCents: 1 });
    expect(parsed).not.toHaveProperty('grossCents');
    expect(parsed.items[0]).toMatchObject({ privateSharePct: 0, details: {}, statedTax: null });
  });

  it('an item amount is a positive integer in cents, or missing', () => {
    const item = { categoryId: null, description: null };
    expect(receiptDraftItemSchema.safeParse({ ...item, amountCents: null }).success).toBe(true);
    for (const amountCents of [0, -5, 12.5]) {
      expect(receiptDraftItemSchema.safeParse({ ...item, amountCents }).success).toBe(false);
    }
  });

  it('R-BEL-10: the private share is a whole percentage from 0 to 100', () => {
    const item = { categoryId: ID, amountCents: 4990, description: null };
    expect(receiptDraftItemSchema.parse({ ...item, privateSharePct: 30 }).privateSharePct).toBe(30);
    for (const privateSharePct of [-1, 101, 12.5]) {
      expect(receiptDraftItemSchema.safeParse({ ...item, privateSharePct }).success).toBe(false);
    }
  });

  it('R-EUR-10: details are texts under the keys a category may ask for', () => {
    const item = { categoryId: ID, amountCents: 8400, description: null };
    expect(
      receiptDraftItemSchema.safeParse({
        ...item,
        details: { occasion: 'Projektabschluss', participants: 'Lena Brandt, Jonas Petersen' },
      }).success,
    ).toBe(true);
    expect(receiptDraftItemSchema.safeParse({ ...item, details: { colour: 'x' } }).success).toBe(
      false,
    );
    expect(receiptDraftItemSchema.safeParse({ ...item, details: { occasion: ' ' } }).success).toBe(
      false,
    );
  });

  it('RCP-07: the original amount is positive and in a foreign currency', () => {
    expect(
      receiptOriginalAmountSchema.safeParse({ amountCents: 2000, currency: 'USD' }).success,
    ).toBe(true);
    expect(
      receiptOriginalAmountSchema.safeParse({ amountCents: 2000, currency: 'EUR' }).success,
    ).toBe(false);
    expect(receiptOriginalAmountSchema.safeParse({ amountCents: 0, currency: 'USD' }).success).toBe(
      false,
    );
  });

  it('limits tags and items', () => {
    expect(
      receiptDraftContentSchema.safeParse({
        ...content,
        tags: Array.from({ length: 21 }, () => 'a'),
      }).success,
    ).toBe(false);
    expect(
      receiptDraftContentSchema.safeParse({
        ...content,
        items: Array.from({ length: 51 }, () => content.items[0]),
      }).success,
    ).toBe(false);
  });
});

describe('requests', () => {
  it('RCP-09: a draft from a bank line names the line, any other draft does not', () => {
    expect(createReceiptDraftRequestSchema.parse({})).toEqual({
      source: 'manual',
      direction: 'expense',
    });
    expect(
      createReceiptDraftRequestSchema.safeParse({ source: 'transaction', transactionId: ID })
        .success,
    ).toBe(true);
    expect(createReceiptDraftRequestSchema.safeParse({ source: 'transaction' }).success).toBe(
      false,
    );
    expect(
      createReceiptDraftRequestSchema.safeParse({ source: 'manual', transactionId: ID }).success,
    ).toBe(false);
  });

  it('R-BEL-03: cancelling needs a reason', () => {
    expect(cancelReceiptRequestSchema.parse({ reason: 'Falscher Betrag' }).reenter).toBe(false);
    expect(cancelReceiptRequestSchema.safeParse({ reason: '  ' }).success).toBe(false);
  });

  it('the list shows the newest first by default', () => {
    expect(receiptListQuerySchema.parse({})).toMatchObject({ tab: 'all', sort: '-added' });
    expect(receiptListQuerySchema.safeParse({ tab: 'sent' }).success).toBe(false);
  });
});

describe('events', () => {
  it('receipt.finalized carries what the allocation needs and no texts', () => {
    expect(ReceiptFinalized.type).toBe('receipt.finalized');
    const payload = {
      receiptId: ID,
      direction: 'expense',
      contactId: null,
      receiptDate: '2027-03-04',
      dueDate: null,
      grossCents: 2380,
      paymentMethod: 'cash',
      paidOn: '2027-03-04',
      sourceTransactionId: null,
      reverseCharge: 'none',
      fileId: ID,
    };
    expect(ReceiptFinalized.schema.parse({ ...payload, counterpartyName: 'x' })).toEqual(payload);
  });
});
