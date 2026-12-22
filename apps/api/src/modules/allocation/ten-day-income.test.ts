// The ten-day rule on the income side (R-EUR-06, § 11 Abs. 1 Satz 2 EStG): the monthly payment of
// a maintenance contract is the textbook case of a regularly recurring income. Pure, no database;
// invented data only. From the review of the tax logic (6.2).
import type { Invoice } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import { recognitionFor } from './allocate.ts';
import { fromInvoice } from './documents.ts';

/** An invoice of a monthly maintenance contract for December 2026, due 05.01.2027. */
const decemberInvoice = {
  id: '01900000-0000-7000-8000-000000000001',
  kind: 'invoice',
  status: 'open',
  number: 'RE-700',
  contactId: null,
  recipient: null,
  invoiceDate: '2026-12-22',
  dueDate: '2027-01-05',
  serviceDate: null,
  servicePeriodStart: '2026-12-01',
  servicePeriodEnd: '2026-12-31',
  grossCents: 450_00,
  openCents: 450_00,
  finalizedAt: '2026-12-22T09:00:00.000Z',
  recurringTemplateId: '01900000-0000-7000-8000-0000000000aa',
  recurringPeriodStart: '2026-12-01',
} as unknown as Invoice;

const single = { ...decemberInvoice, recurringTemplateId: null } as Invoice;
const correction = {
  ...decemberInvoice,
  kind: 'correction',
  grossCents: -450_00,
  openCents: -450_00,
} as Invoice;

describe('the ten-day rule for recurring income (R-EUR-06)', () => {
  it('R-EUR-06 an invoice made by a recurring template counts as recurring', () => {
    expect(fromInvoice(decemberInvoice).isRecurring).toBe(true);
    expect(fromInvoice(single).isRecurring).toBe(false);
  });

  it('R-EUR-06 paid 04.01.2027, due 05.01.2027, December service → counts on 31.12.2026', () => {
    const recognition = recognitionFor(
      '2027-01-04',
      { applyTenDayRule: true },
      fromInvoice(decemberInvoice),
    );
    expect(recognition).toMatchObject({ recognizedOn: '2026-12-31', tenDayRule: true });
  });

  it('R-EUR-06 paid on 11.01. the booking day counts – outside the window', () => {
    const recognition = recognitionFor(
      '2027-01-11',
      { applyTenDayRule: true },
      fromInvoice(decemberInvoice),
    );
    expect(recognition).toMatchObject({ recognizedOn: '2027-01-11', tenDayRule: false });
  });

  it('R-EUR-06 the user can opt out: then the booking day counts', () => {
    const recognition = recognitionFor(
      '2027-01-04',
      { applyTenDayRule: false },
      fromInvoice(decemberInvoice),
    );
    expect(recognition).toMatchObject({ recognizedOn: '2027-01-04', tenDayRule: false });
  });

  it('R-EUR-06 a single invoice is not moved', () => {
    const recognition = recognitionFor(
      '2027-01-04',
      { applyTenDayRule: true },
      fromInvoice(single),
    );
    expect(recognition.recognizedOn).toBe('2027-01-04');
  });

  it('R-EUR-06 the refund of a correction is never moved, whatever made the invoice', () => {
    const doc = fromInvoice(correction);
    expect(doc.isRecurring).toBe(false);
    expect(recognitionFor('2027-01-04', { applyTenDayRule: true }, doc).recognizedOn).toBe(
      '2027-01-04',
    );
  });
});
