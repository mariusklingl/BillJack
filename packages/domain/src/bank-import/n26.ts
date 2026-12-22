// Profile `n26_csv` (R-BANK-01): 11 columns, UTF-8, comma, ISO dates, a dot as decimal separator
// with a varying number of decimals, negative = money out.
import {
  isValidIban,
  normalizeIban,
  type ImportRowProblem,
  type OriginalAmount,
  type TransactionType,
} from '@billjack/contracts';
import { isIsoDate } from '../shared/iso-date.ts';
import { parseDecimalCents } from './amount.ts';
import type { ImportProfile, RowResult } from './profile.ts';

export const N26_HEADER = [
  'Booking Date',
  'Value Date',
  'Partner Name',
  'Partner Iban',
  'Type',
  'Payment Reference',
  'Account Name',
  'Amount (EUR)',
  'Original Amount',
  'Original Currency',
  'Exchange Rate',
] as const;

const TYPES: Readonly<Record<string, TransactionType>> = {
  Presentment: 'card',
  'Presentment Refund': 'card_refund',
  'Credit Transfer': 'transfer',
  'Debit Transfer': 'transfer',
  'Direct Debit': 'direct_debit',
  Reward: 'reward',
};

const EXCHANGE_RATE = /^\d{1,6}(\.\d{1,12})?$/;
const CURRENCY = /^[A-Z]{3}$/;

const text = (value: string | undefined): string | null => {
  const trimmed = (value ?? '').trim();
  return trimmed === '' ? null : trimmed;
};

const problem = (kind: ImportRowProblem, value: string | null): RowResult => ({
  ok: false,
  problem: kind,
  value,
});

function readOriginal(
  amount: string,
  currency: string,
  rate: string,
): { original: OriginalAmount | null } | { problem: RowResult } {
  // No foreign currency: `EUR` or nothing – the other two columns are of no interest then.
  if (currency === '' || currency === 'EUR') return { original: null };
  if (!CURRENCY.test(currency)) return { problem: problem('currency_invalid', currency) };
  const cents = parseDecimalCents(amount);
  if (cents === null || cents <= 0) {
    return { problem: problem('original_amount_invalid', amount) };
  }
  if (rate !== '' && !EXCHANGE_RATE.test(rate)) {
    return { problem: problem('exchange_rate_invalid', rate) };
  }
  return { original: { amountCents: cents, currency, exchangeRate: rate === '' ? null : rate } };
}

function parseRow(columns: readonly string[]): RowResult {
  if (columns.length !== N26_HEADER.length) {
    return problem('column_count', String(columns.length));
  }
  const cell = (index: number): string => (columns[index] ?? '').trim();
  const bookingDate = cell(0);
  if (!isIsoDate(bookingDate)) return problem('booking_date_invalid', bookingDate);
  const valueDate = cell(1);
  if (valueDate !== '' && !isIsoDate(valueDate)) return problem('value_date_invalid', valueDate);
  const amountCents = parseDecimalCents(cell(7));
  if (amountCents === null) return problem('amount_invalid', cell(7));
  if (amountCents === 0) return problem('amount_zero', cell(7));
  const original = readOriginal(cell(8), cell(9), cell(10));
  if ('problem' in original) return original.problem;

  const iban = normalizeIban(cell(3));
  return {
    ok: true,
    movement: {
      bookingDate,
      valueDate: valueDate === '' ? null : valueDate,
      counterpartyName: text(columns[2]),
      counterpartyIban: iban !== '' && isValidIban(iban) ? iban : null,
      type: TYPES[cell(4)] ?? 'other',
      reference: text(columns[5]),
      amountCents,
      original: original.original,
    },
  };
}

export const n26Profile: ImportProfile = { id: 'n26_csv', header: N26_HEADER, parseRow };
