import { describe, expect, it } from 'vitest';
import { correctedInvoiceStatus, correctionEffect, correctionStatus } from './effect.ts';

describe('correctionEffect', () => {
  it('R-KOR-05: cancelling an open invoice settles both documents – nothing owed back', () => {
    expect(
      correctionEffect({
        invoiceGrossCents: 25500,
        invoiceOpenCents: 25500,
        creditedBeforeCents: 0,
        creditedCents: 25500,
      }),
    ).toEqual({
      creditedCents: 25500,
      invoiceOpenBeforeCents: 25500,
      invoiceOpenAfterCents: 0,
      invoiceStatusAfter: 'cancelled',
      refundDueCents: 0,
    });
  });

  it('R-KOR-05: cancelling a paid invoice leaves the whole amount owed back', () => {
    expect(
      correctionEffect({
        invoiceGrossCents: 25500,
        invoiceOpenCents: 0,
        creditedBeforeCents: 0,
        creditedCents: 25500,
      }),
    ).toMatchObject({
      invoiceOpenAfterCents: 0,
      invoiceStatusAfter: 'cancelled',
      refundDueCents: 25500,
    });
  });

  it('R-KOR-05: a partly paid invoice – first the open amount, the rest owed back', () => {
    // 1.000,00 € invoiced, 600,00 € paid: 400,00 € open.
    const smaller = correctionEffect({
      invoiceGrossCents: 100000,
      invoiceOpenCents: 40000,
      creditedBeforeCents: 0,
      creditedCents: 30000,
    });
    expect(smaller).toMatchObject({
      invoiceOpenAfterCents: 10000,
      invoiceStatusAfter: 'partially_paid',
      refundDueCents: 0,
    });
    const larger = correctionEffect({
      invoiceGrossCents: 100000,
      invoiceOpenCents: 40000,
      creditedBeforeCents: 0,
      creditedCents: 60000,
    });
    expect(larger).toMatchObject({
      invoiceOpenAfterCents: 0,
      invoiceStatusAfter: 'paid',
      refundDueCents: 20000,
    });
  });

  it('R-KOR-05: several corrections of an unpaid invoice – open, then cancelled', () => {
    const first = correctionEffect({
      invoiceGrossCents: 100000,
      invoiceOpenCents: 100000,
      creditedBeforeCents: 0,
      creditedCents: 30000,
    });
    expect(first).toMatchObject({ invoiceOpenAfterCents: 70000, invoiceStatusAfter: 'open' });
    const second = correctionEffect({
      invoiceGrossCents: 100000,
      invoiceOpenCents: first.invoiceOpenAfterCents,
      creditedBeforeCents: 30000,
      creditedCents: 70000,
    });
    expect(second).toMatchObject({
      invoiceOpenAfterCents: 0,
      invoiceStatusAfter: 'cancelled',
      refundDueCents: 0,
    });
  });

  it('R-KOR-04: refuses to credit more than the invoice total, or nothing', () => {
    const input = {
      invoiceGrossCents: 100000,
      invoiceOpenCents: 100000,
      creditedBeforeCents: 50000,
      creditedCents: 50001,
    };
    expect(() => correctionEffect(input)).toThrow(RangeError);
    expect(() => correctionEffect({ ...input, creditedCents: 0 })).toThrow(RangeError);
  });
});

describe('correctedInvoiceStatus', () => {
  it('R-RE-07: measures paid and open against what corrections left of the invoice', () => {
    const status = (openCents: number) =>
      correctedInvoiceStatus({ grossCents: 100000, creditedCents: 30000, openCents });
    expect(status(70000)).toBe('open');
    expect(status(20000)).toBe('partially_paid');
    expect(status(0)).toBe('paid');
    expect(
      correctedInvoiceStatus({ grossCents: 100000, creditedCents: 0, openCents: 100000 }),
    ).toBe('open');
  });
});

describe('correctionStatus', () => {
  it('R-KOR-05: settled when nothing is owed back, open while all of it is', () => {
    expect(correctionStatus({ creditedCents: 25500, refundDueCents: 0 })).toBe('paid');
    expect(correctionStatus({ creditedCents: 25500, refundDueCents: 25500 })).toBe('open');
    expect(correctionStatus({ creditedCents: 25500, refundDueCents: 500 })).toBe('partially_paid');
  });
});
