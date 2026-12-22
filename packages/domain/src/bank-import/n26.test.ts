import { describe, expect, it } from 'vitest';
import { parseDecimalCents } from './amount.ts';
import { n26Profile } from './n26.ts';

const columns = (overrides: Partial<Record<number, string>> = {}): string[] => {
  const base = [
    '2027-03-02',
    '2027-03-02',
    'Muster Hosting GmbH',
    'DE89 3704 0044 0532 0130 00',
    'Debit Transfer',
    'RE 4711 Hosting',
    'Geschäftskonto',
    '-107.1',
    '',
    '',
    '',
  ];
  for (const [index, value] of Object.entries(overrides)) base[Number(index)] = value ?? '';
  return base;
};

describe('R-GELD-01 / R-BANK-01: amounts without a float', () => {
  it.each([
    ['-107.1', -10710],
    ['250.00', 25000],
    ['0.31', 31],
    ['-0.05', -5],
    ['12', 1200],
    ['9007199254740.99', 900719925474099],
  ])('%s → %d cents', (text, cents) => {
    expect(parseDecimalCents(text)).toBe(cents);
  });

  it.each(['', '1e3', '1.234', '1,50', '1.234,50', '+5.00', '5.', '.5', ' 5', '-14;85', 'abc'])(
    '%j is not an amount',
    (text) => {
      expect(parseDecimalCents(text)).toBeNull();
    },
  );
});

describe('R-BANK-01: profile n26_csv', () => {
  it('reads a line into a movement', () => {
    const result = n26Profile.parseRow(columns());
    expect(result).toEqual({
      ok: true,
      movement: {
        bookingDate: '2027-03-02',
        valueDate: '2027-03-02',
        counterpartyName: 'Muster Hosting GmbH',
        counterpartyIban: 'DE89370400440532013000',
        type: 'transfer',
        reference: 'RE 4711 Hosting',
        amountCents: -10710,
        original: null,
      },
    });
  });

  it('maps the booking types', () => {
    const typeOf = (type: string) => {
      const result = n26Profile.parseRow(columns({ 4: type }));
      return result.ok ? result.movement.type : null;
    };
    expect(typeOf('Presentment')).toBe('card');
    expect(typeOf('Presentment Refund')).toBe('card_refund');
    expect(typeOf('Credit Transfer')).toBe('transfer');
    expect(typeOf('Debit Transfer')).toBe('transfer');
    expect(typeOf('Direct Debit')).toBe('direct_debit');
    expect(typeOf('Reward')).toBe('reward');
    expect(typeOf('Something New')).toBe('other');
    expect(typeOf('')).toBe('other');
  });

  it('reads a foreign currency; EUR or no currency means none', () => {
    const usd = n26Profile.parseRow(
      columns({ 8: '12.5', 9: 'USD', 10: '1.0843270000', 4: 'Presentment' }),
    );
    expect(usd.ok && usd.movement.original).toEqual({
      amountCents: 1250,
      currency: 'USD',
      exchangeRate: '1.0843270000',
    });
    for (const currency of ['EUR', '']) {
      const eur = n26Profile.parseRow(columns({ 8: '9.99', 9: currency }));
      expect(eur.ok && eur.movement.original).toBeNull();
    }
  });

  it('turns an invalid partner IBAN into null, not into an error; empty texts into null', () => {
    const result = n26Profile.parseRow(columns({ 3: 'DE00 1234', 2: '', 5: '  ' }));
    expect(result.ok && result.movement).toMatchObject({
      counterpartyIban: null,
      counterpartyName: null,
      reference: null,
    });
  });

  it.each([
    ['booking_date_invalid', { 0: '2027-06-1' }, '2027-06-1'],
    ['booking_date_invalid', { 0: '2027-02-30' }, '2027-02-30'],
    ['value_date_invalid', { 1: '01.03.2027' }, '01.03.2027'],
    ['amount_invalid', { 7: '-14;85' }, '-14;85'],
    ['amount_invalid', { 7: '1.234,50' }, '1.234,50'],
    ['amount_invalid', { 7: '' }, ''],
    ['amount_zero', { 7: '0.00' }, '0.00'],
    ['original_amount_invalid', { 8: 'x', 9: 'USD' }, 'x'],
    ['original_amount_invalid', { 8: '-3.00', 9: 'USD' }, '-3.00'],
    ['currency_invalid', { 8: '3.00', 9: 'usd' }, 'usd'],
    ['exchange_rate_invalid', { 8: '3.00', 9: 'USD', 10: '1,08' }, '1,08'],
  ] as const)('%s: %j', (problem, overrides, value) => {
    expect(n26Profile.parseRow(columns(overrides))).toEqual({ ok: false, problem, value });
  });

  it('refuses a wrong number of columns', () => {
    expect(n26Profile.parseRow(columns().slice(0, 10))).toEqual({
      ok: false,
      problem: 'column_count',
      value: '10',
    });
  });
});
