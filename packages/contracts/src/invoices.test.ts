import { describe, expect, it } from 'vitest';
import { discountSchema, documentSnapshotSchema, quantityMilliSchema } from './documents.ts';
import { InvoiceFinalized } from './events/invoices.ts';
import {
  finalizeInvoiceRequestSchema,
  invoiceDraftContentSchema,
  invoiceListQuerySchema,
  updateInvoiceDraftRequestSchema,
} from './invoices.ts';

const emptyDraft = {
  contactId: null,
  recipient: null,
  placeOfSupply: 'DE',
  invoiceDate: null,
  serviceDate: null,
  servicePeriodStart: null,
  servicePeriodEnd: null,
  paymentTermDays: null,
  reference: null,
  subject: null,
  headerText: null,
  footerText: null,
  items: [],
  totalDiscount: null,
};

const item = {
  productId: null,
  name: 'Website-Pflege',
  description: null,
  quantityMilli: 1500,
  unit: 'Stunden',
  unitPriceCents: 8500,
  discount: null,
};

describe('invoice draft', () => {
  it('R-RE-01: may be nearly empty – completeness is the business of the check', () => {
    expect(invoiceDraftContentSchema.safeParse(emptyDraft).success).toBe(true);
    expect(
      invoiceDraftContentSchema.safeParse({ ...emptyDraft, items: [{ ...item, name: '' }] })
        .success,
    ).toBe(true);
  });

  it('R-GELD-01: takes money and quantities as integers only', () => {
    const withItem = (change: object) =>
      invoiceDraftContentSchema.safeParse({ ...emptyDraft, items: [{ ...item, ...change }] })
        .success;
    expect(withItem({})).toBe(true);
    expect(withItem({ unitPriceCents: 33.33 })).toBe(false);
    expect(withItem({ quantityMilli: 1.5 })).toBe(false);
    expect(quantityMilliSchema.safeParse(1500).success).toBe(true);
  });

  it('never accepts calculated amounts or a number from the client', () => {
    const parsed = invoiceDraftContentSchema.parse({
      ...emptyDraft,
      grossCents: 1,
      number: 'RE-1',
      status: 'paid',
    });
    expect(parsed).not.toHaveProperty('grossCents');
    expect(parsed).not.toHaveProperty('number');
    expect(parsed).not.toHaveProperty('status');
  });

  it('needs the revision the client read', () => {
    expect(updateInvoiceDraftRequestSchema.safeParse({ content: emptyDraft }).success).toBe(false);
    expect(
      updateInvoiceDraftRequestSchema.safeParse({ revision: 3, content: emptyDraft }).success,
    ).toBe(true);
  });

  it('limits the number of items and the place of supply', () => {
    const many = Array.from({ length: 201 }, () => item);
    expect(invoiceDraftContentSchema.safeParse({ ...emptyDraft, items: many }).success).toBe(false);
    expect(
      invoiceDraftContentSchema.safeParse({ ...emptyDraft, placeOfSupply: 'MARS' }).success,
    ).toBe(false);
  });
});

describe('discount', () => {
  it('is a share in basis points up to 100 % or a positive amount in cents', () => {
    expect(discountSchema.safeParse({ type: 'percent', basisPoints: 750 }).success).toBe(true);
    expect(discountSchema.safeParse({ type: 'percent', basisPoints: 10_001 }).success).toBe(false);
    expect(discountSchema.safeParse({ type: 'percent', basisPoints: 7.5 }).success).toBe(false);
    expect(discountSchema.safeParse({ type: 'amount', cents: 500 }).success).toBe(true);
    expect(discountSchema.safeParse({ type: 'amount', cents: 0 }).success).toBe(false);
    expect(discountSchema.safeParse({ type: 'amount', basisPoints: 500 }).success).toBe(false);
  });
});

describe('finalize request', () => {
  it('R-KU-07, R-RE-08: acknowledges nothing unless told so', () => {
    expect(finalizeInvoiceRequestSchema.parse({ revision: 2 })).toEqual({
      revision: 2,
      acknowledge: { thresholdExceeded: false, dateBeforeLastReason: null },
    });
    expect(
      finalizeInvoiceRequestSchema.parse({ revision: 2, acknowledge: { thresholdExceeded: true } })
        .acknowledge,
    ).toEqual({ thresholdExceeded: true, dateBeforeLastReason: null });
  });
});

describe('invoice list query', () => {
  it('defaults to invoices, all tabs, newest first', () => {
    expect(invoiceListQuerySchema.parse({})).toMatchObject({
      kind: 'invoice',
      tab: 'all',
      sort: '-date',
    });
    expect(invoiceListQuerySchema.safeParse({ tab: 'deleted' }).success).toBe(false);
    expect(invoiceListQuerySchema.safeParse({ from: '14.06.2027' }).success).toBe(false);
  });
});

describe('document snapshot', () => {
  it('allows a draft without number, dates and tax status', () => {
    const draft = {
      kind: 'invoice',
      number: null,
      correction: null,
      issuer: {
        name: '',
        nameAddition: null,
        owner: null,
        legalForm: null,
        addressLines: [],
        country: 'DE',
        phone: null,
        email: null,
        website: null,
        taxNumber: null,
        vatId: null,
        bank: null,
        logoFileId: null,
        smallBusinessNotice: '',
      },
      recipient: {
        name: '',
        contactPerson: null,
        addressLines: [],
        country: null,
        vatId: null,
        number: null,
      },
      invoiceDate: null,
      service: null,
      dueDate: null,
      paymentTermDays: null,
      reference: null,
      subject: '',
      headerText: '',
      footerText: '',
      items: [],
      subtotalCents: 0,
      totalDiscount: null,
      totalDiscountCents: 0,
      netCents: 0,
      taxCents: 0,
      grossCents: 0,
      currency: 'EUR',
      taxMode: null,
      placeOfSupply: 'DE',
      notices: [],
    };
    const result = documentSnapshotSchema.safeParse(draft);
    expect(result.success ? [] : result.error.issues).toEqual([]);
  });
});

describe('invoice events', () => {
  it('carry a stable name and version', () => {
    expect(InvoiceFinalized.type).toBe('invoice.finalized');
    expect(InvoiceFinalized.version).toBe(1);
  });
});
