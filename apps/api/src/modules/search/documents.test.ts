// What the index holds for each kind of record: built from the read model of the module, only
// what the list shows, and nothing for what is not searched (drafts, archived records).
import type { Contact, Invoice, Product, Receipt, Transaction } from '@billjack/contracts';
import { describe, expect, it } from 'vitest';
import {
  amountWords,
  contactDocument,
  invoiceDocument,
  productDocument,
  receiptDocument,
  searchTextOf,
  transactionDocument,
} from './documents.ts';

const id = (n: number) => `01939f6e-0000-7000-8000-${String(n).padStart(12, '0')}`;

const contact = (change: Partial<Contact> = {}): Contact =>
  ({
    id: id(1),
    number: 'K-1001',
    displayName: 'Sonnenhof GmbH',
    notes: 'Zahlt immer spät',
    addresses: [
      { id: id(9), street: 'Nebenweg 1', zip: '20095', city: 'Hamburg', isBilling: false },
      { id: id(8), street: 'Werftstraße 8', zip: '24143', city: 'Kiel', isBilling: true },
    ],
    channels: [
      { id: id(7), kind: 'email', value: 'Buchhaltung@Sonnenhof.example', isBillingEmail: true },
      { id: id(6), kind: 'phone', value: '0431 123456', isBillingEmail: false },
    ],
    bankAccounts: [{ id: id(5), iban: 'DE44990123453000000005', holder: 'Sonnenhof GmbH' }],
    archivedAt: null,
    ...change,
  }) as unknown as Contact;

describe('contactDocument', () => {
  it('holds name, number, city of the billing address and billing e-mail – lower case', () => {
    const doc = contactDocument(contact());
    expect(doc).toMatchObject({
      entityType: 'contact',
      title: 'Sonnenhof GmbH',
      subtitle: 'K-1001 · Kiel',
      documentDate: null,
      amountCents: null,
    });
    expect(doc?.searchText).toBe('sonnenhof gmbh k-1001 kiel buchhaltung@sonnenhof.example');
  });

  it('leaves out notes, phone numbers, street and bank details', () => {
    const text = contactDocument(contact())?.searchText ?? '';
    for (const secret of ['spät', '0431', 'werft', 'de44', '99012345', 'hamburg']) {
      expect(text).not.toContain(secret);
    }
  });

  it('is nothing for an archived contact', () => {
    expect(contactDocument(contact({ archivedAt: '2027-03-01T10:00:00.000Z' }))).toBeNull();
  });
});

describe('productDocument', () => {
  const product = (change: Partial<Product> = {}): Product =>
    ({
      id: id(2),
      number: 'P-1001',
      name: 'Website-Pflege',
      description: 'Interne Beschreibung',
      internalNote: 'nur für uns',
      priceCents: 9000,
      archivedAt: null,
      ...change,
    }) as unknown as Product;

  it('holds name and number, not the description or the internal note', () => {
    const doc = productDocument(product());
    expect(doc).toMatchObject({ title: 'Website-Pflege', subtitle: 'P-1001', amountCents: 9000 });
    expect(doc?.searchText).toBe('website-pflege p-1001');
  });

  it('is nothing for an archived product', () => {
    expect(productDocument(product({ archivedAt: '2027-03-01T10:00:00.000Z' }))).toBeNull();
  });
});

describe('invoiceDocument', () => {
  const invoice = (change: Partial<Invoice> = {}): Invoice =>
    ({
      id: id(3),
      kind: 'invoice',
      status: 'open',
      number: 'RE-2677',
      invoiceDate: '2027-03-01',
      grossCents: 123456,
      subject: 'Relaunch',
      headerText: 'Interner Kopftext',
      recipient: { name: 'Sonnenhof GmbH', addressLines: ['Werftstraße 8'] },
      finalizedAt: '2027-03-01T09:00:00.000Z',
      ...change,
    }) as unknown as Invoice;

  it('holds number, recipient, subject and the amount as people type it', () => {
    const doc = invoiceDocument(invoice());
    expect(doc).toMatchObject({
      entityType: 'invoice',
      title: 'RE-2677',
      subtitle: 'Sonnenhof GmbH · Relaunch',
      documentDate: '2027-03-01',
      amountCents: 123456,
      status: 'open',
    });
    expect(doc?.searchText).toBe('re-2677 sonnenhof gmbh relaunch 1234,56 1.234,56');
    expect(doc?.searchText).not.toContain('kopftext');
  });

  it('files a correction as its own kind', () => {
    expect(invoiceDocument(invoice({ kind: 'correction' }))?.entityType).toBe('correction');
  });

  it('is nothing for a draft', () => {
    expect(
      invoiceDocument(invoice({ finalizedAt: null, number: null, status: 'draft' })),
    ).toBeNull();
  });
});

describe('receiptDocument', () => {
  const receipt = (change: Partial<Receipt> = {}): Receipt =>
    ({
      id: id(4),
      status: 'open',
      number: 'ER-4711',
      counterpartyName: 'Papierhaus Nord GmbH',
      receiptDate: '2027-03-04',
      grossCents: 4990,
      notes: 'privat?',
      tags: ['büro'],
      finalizedAt: '2027-03-04T09:00:00.000Z',
      ...change,
    }) as unknown as Receipt;

  it('holds the other side, the number and the amount – not the notes or tags', () => {
    const doc = receiptDocument(receipt());
    expect(doc).toMatchObject({
      title: 'Papierhaus Nord GmbH',
      subtitle: 'ER-4711',
      status: 'open',
    });
    expect(doc?.searchText).toBe('papierhaus nord gmbh er-4711 49,90');
  });

  it('falls back to the number, then to a plain word', () => {
    expect(receiptDocument(receipt({ counterpartyName: null }))).toMatchObject({
      title: 'ER-4711',
      subtitle: null,
    });
    expect(receiptDocument(receipt({ counterpartyName: null, number: null }))?.title).toBe('Beleg');
  });

  it('is nothing for a draft; a cancelled receipt stays', () => {
    expect(receiptDocument(receipt({ finalizedAt: null, status: 'draft' }))).toBeNull();
    expect(receiptDocument(receipt({ status: 'cancelled' }))?.status).toBe('cancelled');
  });
});

describe('transactionDocument', () => {
  const transaction = (change: Partial<Transaction> = {}): Transaction =>
    ({
      id: id(5),
      bookingDate: '2027-03-03',
      counterpartyName: 'Sonnenhof GmbH',
      counterpartyIban: 'DE44990123453000000005',
      reference: 'Rechnung RE-2677',
      amountCents: -25500,
      state: 'open',
      note: 'geklärt',
      ...change,
    }) as unknown as Transaction;

  it('holds counterparty, reference and amount – never the IBAN or the note', () => {
    const doc = transactionDocument(transaction());
    expect(doc).toMatchObject({
      entityType: 'transaction',
      title: 'Sonnenhof GmbH',
      subtitle: 'Rechnung RE-2677',
      documentDate: '2027-03-03',
      amountCents: -25500,
      status: 'open',
    });
    expect(doc.searchText).toBe('sonnenhof gmbh rechnung re-2677 255,00');
    expect(doc.searchText).not.toMatch(/de02|geklärt/);
  });

  it('uses the reference as title when there is no counterparty', () => {
    expect(transactionDocument(transaction({ counterpartyName: null }))).toMatchObject({
      title: 'Rechnung RE-2677',
      subtitle: null,
    });
    expect(
      transactionDocument(transaction({ counterpartyName: null, reference: null })).title,
    ).toBe('Bankbewegung');
  });
});

describe('helpers', () => {
  it('amountWords writes cents as the German list does, from the sign-free amount', () => {
    expect(amountWords(5)).toEqual(['0,05']);
    expect(amountWords(-4990)).toEqual(['49,90']);
    expect(amountWords(100000)).toEqual(['1000,00', '1.000,00']);
    expect(amountWords(123456789)).toEqual(['1234567,89', '1.234.567,89']);
    expect(amountWords(null)).toEqual([]);
  });

  it('searchTextOf joins, lower-cases and shortens', () => {
    expect(searchTextOf(['  Ärger  GmbH ', null, undefined, '', 'K-1'])).toBe('ärger gmbh k-1');
    expect(searchTextOf(['x'.repeat(5000)])).toHaveLength(2000);
  });
});
