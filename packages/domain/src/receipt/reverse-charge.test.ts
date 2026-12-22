import { describe, expect, it } from 'vitest';
import {
  endOfFollowingMonth,
  reverseChargeResult,
  type ReverseChargeInput,
} from './reverse-charge.ts';

const input = (overrides: Partial<ReverseChargeInput> = {}): ReverseChargeInput => ({
  kind: 'eu',
  grossCents: 2000,
  foreignCurrency: false,
  baseInputCents: null,
  serviceDay: '2027-05-14',
  invoiceDate: '2027-05-14',
  ...overrides,
});

describe('reverseChargeResult', () => {
  it('R-KU-09: 20,00 € for a service on 14.05.2027 → base 2000, tax 380, quarter 2027-Q2', () => {
    expect(reverseChargeResult(input())).toEqual({
      baseCents: 2000,
      taxCents: 380,
      period: '2027-Q2',
      taxPointDate: '2027-05-14',
      assumptions: [],
    });
  });

  it('R-KU-09: the tax is rounded commercially', () => {
    expect(reverseChargeResult(input({ grossCents: 1050 })).taxCents).toBe(200); // 199,5 → 200
    expect(reverseChargeResult(input({ grossCents: 1049 })).taxCents).toBe(199); // 199,31
    expect(reverseChargeResult(input({ grossCents: 0 })).taxCents).toBe(0);
  });

  it('R-KU-09: refuses what is no date or amount', () => {
    expect(() => reverseChargeResult(input({ serviceDay: '14.05.2027' }))).toThrow(RangeError);
    expect(() => reverseChargeResult(input({ invoiceDate: '2027-13-01' }))).toThrow(RangeError);
    expect(() => reverseChargeResult(input({ grossCents: -1 }))).toThrow(RangeError);
    expect(() => reverseChargeResult(input({ baseInputCents: -1 }))).toThrow(RangeError);
    expect(() => reverseChargeResult(input({ serviceDay: null, invoiceDate: null }))).toThrow(
      RangeError,
    );
  });
});

describe('R-KU-09: the period the tax arises in, by the kind of case', () => {
  // kind, service day (end of the period), invoice date → day the tax arises, quarter
  const cases: [ReverseChargeInput['kind'], string, string, string, string][] = [
    // EU (§ 13b Abs. 1): the period of the service – the invoice date plays no part.
    ['eu', '2027-03-31', '2027-04-03', '2027-03-31', '2027-Q1'],
    ['eu', '2027-04-01', '2027-03-20', '2027-04-01', '2027-Q2'],
    ['eu', '2027-12-31', '2028-01-05', '2027-12-31', '2027-Q4'],
    // Third country (§ 13b Abs. 2 Nr. 1): the invoice, at the latest the end of the next month.
    // The examples of the review: hosting March 2027, invoice 03.04.2027 → Q2.
    ['third_country', '2027-03-31', '2027-04-03', '2027-04-03', '2027-Q2'],
    // Service 30.09.2027, invoice only on 20.11.2027 → at the latest 31.10.2027 → Q4.
    ['third_country', '2027-09-30', '2027-11-20', '2027-10-31', '2027-Q4'],
    // The invoice comes in the same month: its day.
    ['third_country', '2027-03-10', '2027-03-31', '2027-03-31', '2027-Q1'],
    // Invoice on the last allowed day, and one day later.
    ['third_country', '2027-02-15', '2027-03-31', '2027-03-31', '2027-Q1'],
    ['third_country', '2027-02-15', '2027-04-01', '2027-03-31', '2027-Q1'],
    // Over the turn of the year.
    ['third_country', '2027-12-31', '2028-01-04', '2028-01-04', '2028-Q1'],
    ['third_country', '2027-11-30', '2028-02-01', '2027-12-31', '2027-Q4'],
    // Issued before the service (a prepaid year): the invoice decides.
    ['third_country', '2027-12-31', '2027-01-02', '2027-01-02', '2027-Q1'],
  ];
  it.each(cases)('%s, service %s, invoice %s → %s (%s)', (kind, service, invoice, day, period) => {
    const result = reverseChargeResult(input({ kind, serviceDay: service, invoiceDate: invoice }));
    expect(result.taxPointDate).toBe(day);
    expect(result.period).toBe(period);
    expect(result.assumptions).toEqual([]);
  });

  it('without a service day the invoice date stands in – and the result says so', () => {
    for (const kind of ['eu', 'third_country'] as const) {
      const result = reverseChargeResult(
        input({ kind, serviceDay: null, invoiceDate: '2027-07-02' }),
      );
      expect(result).toMatchObject({
        period: '2027-Q3',
        taxPointDate: '2027-07-02',
        assumptions: ['service_date_missing'],
      });
    }
  });

  it('a third-country case without an invoice date takes the latest day – and says so', () => {
    const result = reverseChargeResult(
      input({ kind: 'third_country', serviceDay: '2027-06-30', invoiceDate: null }),
    );
    expect(result).toMatchObject({
      period: '2027-Q3',
      taxPointDate: '2027-07-31',
      assumptions: ['invoice_date_missing'],
    });
  });

  it('the end of the following month, in short months and over the year', () => {
    expect(endOfFollowingMonth('2027-01-31')).toBe('2027-02-28');
    expect(endOfFollowingMonth('2028-01-15')).toBe('2028-02-29');
    expect(endOfFollowingMonth('2027-11-30')).toBe('2027-12-31');
    expect(endOfFollowingMonth('2027-12-01')).toBe('2028-01-31');
  });
});

describe('R-KU-09/R-BEL-05: the base of a receipt in foreign currency', () => {
  it('the base converted with the BMF monthly rate decides: USD 100,00 at 0,9310 → 93,10 €, tax 17,69 €', () => {
    const result = reverseChargeResult(
      input({ grossCents: 9200, foreignCurrency: true, baseInputCents: 9310 }),
    );
    expect(result).toMatchObject({ baseCents: 9310, taxCents: 1769, assumptions: [] });
  });

  it('without it the EUR amount entered stands in, marked as provisional', () => {
    const result = reverseChargeResult(input({ grossCents: 9200, foreignCurrency: true }));
    expect(result).toMatchObject({
      baseCents: 9200,
      taxCents: 1748,
      assumptions: ['exchange_rate_estimated'],
    });
  });

  it('a base entered for a receipt in EUR plays no part', () => {
    const result = reverseChargeResult(input({ grossCents: 9200, baseInputCents: 9310 }));
    expect(result).toMatchObject({ baseCents: 9200, assumptions: [] });
  });
});
