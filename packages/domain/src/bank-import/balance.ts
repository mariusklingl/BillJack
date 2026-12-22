// Balance of a payment account (R-BANK-06): opening balance plus all movements. "Saldo laut Bank"
// is only compared, never booked.

/** Opening balance + the sum of all movements. */
export function accountBalance(openingCents: number, amounts: readonly number[]): number {
  let sum = BigInt(openingCents);
  for (const amount of amounts) sum += BigInt(amount);
  if (sum > BigInt(Number.MAX_SAFE_INTEGER) || sum < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError('Balance exceeds the safe integer range');
  }
  return Number(sum);
}

/**
 * What the bank says minus what BillJack calculates for the same day (opening balance + the
 * movements up to and including the bank's date). Anything but 0 is a warning.
 */
export function bankBalanceDifference(
  bankBalanceCents: number,
  openingCents: number,
  movementsUntilBankDateCents: number,
): number {
  return bankBalanceCents - accountBalance(openingCents, [movementsUntilBankDateCents]);
}

/** The movements of one day, added up. */
export interface DailySum {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly sumCents: number;
}

/**
 * The lowest balance a cash box shows at the end of any day (R-GOBD-08: the cash box is never
 * negative – on no day, not only today). The opening balance counts as the first value: with no
 * movement the result is the opening balance. `days` need not be sorted and may name a day twice.
 */
export function lowestDailyBalance(openingCents: number, days: readonly DailySum[]): number {
  const sorted = [...days].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  let balance = openingCents;
  let lowest = openingCents;
  for (let index = 0; index < sorted.length; index += 1) {
    const day = sorted[index];
    if (!day) continue;
    balance = accountBalance(balance, [day.sumCents]);
    // A day named twice ends with its last part.
    if (sorted[index + 1]?.date === day.date) continue;
    if (balance < lowest) lowest = balance;
  }
  return lowest;
}
