import { describe, expect, it } from 'vitest';
import {
  createManualTransactionRequestSchema,
  createPaymentAccountRequestSchema,
  originalAmountSchema,
  transactionListQuerySchema,
  updatePaymentAccountRequestSchema,
} from './banking.ts';
import { BankImported } from './events/banking.ts';

// The published example IBAN of the standard, not an account of anybody.
const EXAMPLE_IBAN = 'DE89 3704 0044 0532 0130 00';
const ID = '01939f6e-0000-7000-8000-000000000001';

const bank = {
  name: 'Geschäftskonto',
  kind: 'bank',
  iban: EXAMPLE_IBAN,
  importProfile: 'n26_csv',
  openingBalanceCents: 0,
  openingDate: null,
  bankBalanceCents: null,
  bankBalanceDate: null,
};

describe('payment account', () => {
  it('BNK-01: a bank account needs IBAN and import profile, a cash box neither', () => {
    expect(createPaymentAccountRequestSchema.parse(bank).iban).toBe('DE89370400440532013000');
    expect(createPaymentAccountRequestSchema.safeParse({ ...bank, iban: null }).success).toBe(
      false,
    );
    expect(
      createPaymentAccountRequestSchema.safeParse({ ...bank, importProfile: null }).success,
    ).toBe(false);
    expect(
      createPaymentAccountRequestSchema.safeParse({
        ...bank,
        kind: 'cash',
        iban: null,
        importProfile: null,
      }).success,
    ).toBe(true);
    expect(createPaymentAccountRequestSchema.safeParse({ ...bank, kind: 'cash' }).success).toBe(
      false,
    );
  });

  it('cannot be created as the built-in private account, and never changes its kind', () => {
    expect(
      createPaymentAccountRequestSchema.safeParse({
        ...bank,
        kind: 'private',
        iban: null,
        importProfile: null,
      }).success,
    ).toBe(false);
    expect(updatePaymentAccountRequestSchema.parse({ kind: 'cash', name: 'Kasse' })).toEqual({
      name: 'Kasse',
    });
  });

  it('R-BANK-06: bank balance and its date belong together', () => {
    expect(
      createPaymentAccountRequestSchema.safeParse({ ...bank, bankBalanceCents: 684217 }).success,
    ).toBe(false);
    expect(
      createPaymentAccountRequestSchema.safeParse({
        ...bank,
        bankBalanceCents: 684217,
        bankBalanceDate: '2027-06-11',
      }).success,
    ).toBe(true);
  });
});

describe('manual transaction', () => {
  const entry = {
    accountId: ID,
    bookingDate: '2027-06-03',
    direction: 'out',
    amountCents: 880,
    counterpartyName: 'Copyshop Wik',
    reference: 'Ausdrucke Angebot',
  };

  it('R-GELD-01: takes a positive integer amount; the direction gives the sign', () => {
    expect(createManualTransactionRequestSchema.safeParse(entry).success).toBe(true);
    expect(
      createManualTransactionRequestSchema.safeParse({ ...entry, amountCents: -880 }).success,
    ).toBe(false);
    expect(
      createManualTransactionRequestSchema.safeParse({ ...entry, amountCents: 0 }).success,
    ).toBe(false);
    expect(
      createManualTransactionRequestSchema.safeParse({ ...entry, amountCents: 8.8 }).success,
    ).toBe(false);
    expect(
      createManualTransactionRequestSchema.safeParse({ ...entry, direction: 'sideways' }).success,
    ).toBe(false);
  });
});

describe('transactions', () => {
  it('list all accounts, all states, newest first by default', () => {
    expect(transactionListQuerySchema.parse({})).toMatchObject({ tab: 'all', sort: '-date' });
    expect(transactionListQuerySchema.safeParse({ tab: 'partial' }).success).toBe(false);
  });

  it('BNK-07: keep the exchange rate as the bank wrote it – a decimal string, never a float', () => {
    expect(
      originalAmountSchema.safeParse({
        amountCents: 1190,
        currency: 'USD',
        exchangeRate: '1.1442307692',
      }).success,
    ).toBe(true);
    expect(
      originalAmountSchema.safeParse({ amountCents: 1190, currency: 'USD', exchangeRate: 1.14 })
        .success,
    ).toBe(false);
    expect(
      originalAmountSchema.safeParse({ amountCents: 1190, currency: 'usd', exchangeRate: null })
        .success,
    ).toBe(false);
  });
});

describe('bank events', () => {
  it('carry counts and ids, no account data', () => {
    expect(BankImported.type).toBe('bank.imported');
    expect(Object.keys(BankImported.schema.shape)).not.toContain('iban');
  });
});
