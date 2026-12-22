// Tax reserve and prepayments as pure functions. BillJack computes no tax:
// the target is the profit times the rate the user chose herself (R-RES-01), the prepayment
// dates are those of § 37 Abs. 1 EStG with the working-day rule (R-FRIST-02), and the amounts
// come only from the notice she entered. No projection to the end of the year, no tariff.
import type { Cents, TaxPrepaymentQuarter, WorkItemSeverity } from '@billjack/contracts';
import { nextWorkingDay } from '../euer/calc/period.ts';
import { daysBetween } from '../matching/score.ts';
import { divideRoundHalfUp } from '../money/money.ts';

/** 100 % in hundredths of a percent. */
export const FULL_RATE_BP = 10_000;

/**
 * R-RES-01: what should be put aside = max(0, profit of the running year) × rate, the rate in
 * hundredths of a percent, rounded half up to the cent – in integer arithmetic.
 */
export function reserveTarget(profitCents: Cents, rateBp: number): Cents {
  if (!Number.isSafeInteger(profitCents)) throw new RangeError('profit must be integer cents');
  if (!Number.isInteger(rateBp) || rateBp < 0 || rateBp > FULL_RATE_BP) {
    throw new RangeError('rate must be between 0 and 10000 hundredths of a percent');
  }
  if (profitCents <= 0) return 0;
  return Number(divideRoundHalfUp(BigInt(profitCents) * BigInt(rateBp), BigInt(FULL_RATE_BP)));
}

/** What is still open of the target, and what was paid beyond it – never both, never below 0. */
export function reserveBalance(
  targetCents: Cents,
  paidCents: Cents,
): { openCents: Cents; overpaidCents: Cents } {
  return {
    openCents: Math.max(0, targetCents - paidCents),
    overpaidCents: Math.max(0, paidCents - targetCents),
  };
}

const NOMINAL_MONTHS = ['03', '06', '09', '12'] as const;

/**
 * R-FRIST-02: the prepayment dates of a year – 10 March, June, September and December
 * (§ 37 Abs. 1 EStG); on a Saturday, Sunday or nationwide holiday the next working day, by the
 * same function as R-FRIST-01.
 */
export function prepaymentDates(
  year: number,
): { quarter: number; nominalDate: string; dueDate: string }[] {
  return NOMINAL_MONTHS.map((month, index) => {
    const nominalDate = `${String(year)}-${month}-10`;
    return { quarter: index + 1, nominalDate, dueDate: nextWorkingDay(nominalDate) };
  });
}

/**
 * R-FRIST-02: the four dates with the amounts of the notice. A quarter counts as paid when the
 * payments of the year reach the sum of the amounts due up to and including that quarter.
 */
export function prepaymentSchedule(input: {
  readonly year: number;
  readonly amountsCents: readonly [Cents, Cents, Cents, Cents];
  readonly paidCents: Cents;
}): TaxPrepaymentQuarter[] {
  let cumulativeCents = 0;
  return prepaymentDates(input.year).map((date, index) => {
    const amountCents = input.amountsCents[index] ?? 0;
    cumulativeCents += amountCents;
    return {
      ...date,
      amountCents,
      cumulativeCents,
      paid: input.paidCents >= cumulativeCents,
    };
  });
}

/** Days before the date from which a reminder shows (`info`) and turns into a `warning`. */
export const PREPAYMENT_REMINDER_DAYS = { info: 14, warning: 3 } as const;

/**
 * How urgent the reminder of an unpaid prepayment is: from 14 days before the date `info`, from
 * 3 days before `warning`, after the date `urgent`; earlier nothing (`null`).
 */
export function prepaymentReminder(today: string, dueDate: string): WorkItemSeverity | null {
  const days = daysBetween(today, dueDate);
  if (days < 0) return 'urgent';
  if (days <= PREPAYMENT_REMINDER_DAYS.warning) return 'warning';
  if (days <= PREPAYMENT_REMINDER_DAYS.info) return 'info';
  return null;
}
