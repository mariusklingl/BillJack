import { describe, expect, it } from 'vitest';
import {
  contentOf,
  emptyItem,
  parsePercent,
  parseQuantity,
  percentText,
  quantityText,
  type FormState,
} from './editor-state.ts';

const BASE: FormState = {
  contactId: null,
  recipient: null,
  placeOfSupply: 'DE',
  invoiceDate: '2027-06-14',
  serviceKind: 'date',
  serviceDate: '2027-06-10',
  servicePeriodStart: '2027-06-01',
  servicePeriodEnd: '2027-06-30',
  paymentTerm: '14',
  reference: '',
  subject: 'Wartung',
  headerText: '',
  footerText: '',
  items: [emptyItem({ name: 'Pflege', quantity: '3', unitPriceCents: 8500 })],
  totalDiscount: null,
  paymentCode: true,
};

describe('numbers as people write them', () => {
  it('reads quantities with a comma and up to three decimals, nothing else', () => {
    expect(parseQuantity('1,5')).toBe(1500);
    expect(parseQuantity('3')).toBe(3000);
    expect(parseQuantity('0,001')).toBe(1);
    expect(parseQuantity('1.500')).toBeNull();
    expect(parseQuantity('1,5555')).toBeNull();
    expect(parseQuantity('')).toBeNull();
    expect(parseQuantity('-2')).toBeNull();
    expect(quantityText(1500)).toBe('1,5');
    expect(quantityText(3000)).toBe('3');
    expect(quantityText(1)).toBe('0,001');
  });

  it('reads percentages from 0,01 to 100 as basis points', () => {
    expect(parsePercent('7,5')).toBe(750);
    expect(parsePercent('100')).toBe(10_000);
    expect(parsePercent('0')).toBeNull();
    expect(parsePercent('100,01')).toBeNull();
    expect(parsePercent('abc')).toBeNull();
    expect(percentText(750)).toBe('7,5');
    expect(percentText(1000)).toBe('10');
  });
});

describe('contentOf', () => {
  it('sends a date or a period, never both (INV-04)', () => {
    expect(contentOf(BASE).content).toMatchObject({
      serviceDate: '2027-06-10',
      servicePeriodStart: null,
      servicePeriodEnd: null,
    });
    expect(contentOf({ ...BASE, serviceKind: 'period' }).content).toMatchObject({
      serviceDate: null,
      servicePeriodStart: '2027-06-01',
      servicePeriodEnd: '2027-06-30',
    });
  });

  it('turns text into the units of the contract', () => {
    const item = emptyItem({
      name: 'Pflege',
      quantity: '1,5',
      unit: 'Std.',
      unitPriceCents: 8500,
      discount: { kind: 'percent', text: '7,5' },
    });
    const { content, errors } = contentOf({ ...BASE, items: [item] });
    expect(errors).toEqual({});
    expect(content.items[0]).toMatchObject({
      quantityMilli: 1500,
      unit: 'Std.',
      unitPriceCents: 8500,
      discount: { type: 'percent', basisPoints: 750 },
    });
    expect(content.paymentTermDays).toBe(14);
  });

  it('INV-09: an unreadable field is reported, not sent as something else', () => {
    const item = emptyItem({ name: 'Pflege', quantity: '' });
    const { errors } = contentOf({
      ...BASE,
      paymentTerm: '400',
      items: [item],
      totalDiscount: { kind: 'percent', text: 'viel' },
    });
    expect(Object.keys(errors).sort()).toEqual([
      'items.0.quantityMilli',
      'paymentTermDays',
      'totalDiscount',
    ]);
  });
});
