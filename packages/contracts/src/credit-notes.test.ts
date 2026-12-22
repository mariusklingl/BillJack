import { describe, expect, it } from 'vitest';
import {
  cancelInvoiceRequestSchema,
  correctionDraftContentSchema,
  correctionItemSelectionSchema,
  correctionListQuerySchema,
} from './credit-notes.ts';
import { CorrectionFinalized } from './events/credit-notes.ts';

const ID = '01939f6e-0000-7000-8000-000000000001';

describe('what a partial correction credits', () => {
  it('R-KOR-04: quantity and unit price are positive – the sign is the server’s business', () => {
    const valid = { position: 1, quantityMilli: 1500, unitPriceCents: 8500 };
    expect(correctionItemSelectionSchema.parse(valid)).toEqual(valid);
    for (const wrong of [
      { ...valid, quantityMilli: 0 },
      { ...valid, quantityMilli: -1000 },
      { ...valid, unitPriceCents: 0 },
      { ...valid, position: 0 },
    ]) {
      expect(correctionItemSelectionSchema.safeParse(wrong).success).toBe(false);
    }
  });

  it('R-GELD-03: the content carries no amounts and no recipient', () => {
    const parsed = correctionDraftContentSchema.parse({
      reason: 'Eine Stunde zu viel berechnet',
      invoiceDate: '2027-07-02',
      subject: null,
      headerText: null,
      footerText: null,
      items: [{ position: 1, quantityMilli: 1000, unitPriceCents: 8500 }],
      grossCents: -8500,
      recipient: { name: 'Jemand anderes' },
    });
    expect(parsed).not.toHaveProperty('grossCents');
    expect(parsed).not.toHaveProperty('recipient');
  });
});

describe('a cancellation', () => {
  it('R-KOR-03: needs a reason', () => {
    expect(cancelInvoiceRequestSchema.safeParse({ invoiceId: ID, reason: '  ' }).success).toBe(
      false,
    );
    expect(
      cancelInvoiceRequestSchema.parse({ invoiceId: ID, reason: ' Doppelt gestellt ' }),
    ).toEqual({ invoiceId: ID, reason: 'Doppelt gestellt' });
  });
});

describe('the list', () => {
  it('defaults to every correction, newest first', () => {
    expect(correctionListQuerySchema.parse({})).toMatchObject({ tab: 'all', limit: 50 });
  });
});

describe('events', () => {
  it('correction.finalized carries IDs, amounts, dates and kinds – no texts', () => {
    const shape = Object.keys(CorrectionFinalized.schema.shape).sort();
    expect(shape).toEqual(
      [
        'correctionId',
        'correctionKind',
        'creditedCents',
        'invoiceDate',
        'invoiceId',
        'invoiceOpenCents',
        'invoiceStatus',
        'refundDueCents',
      ].sort(),
    );
  });
});
