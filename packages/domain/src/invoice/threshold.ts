// The turnover limit of the small-business regime (R-KU-04, R-KU-06, R-KU-07, § 19 UStG).
import type { Cents, ThresholdLevel } from '@billjack/contracts';
import { addCents } from '../money/money.ts';

/** 100.000 € in the calendar year. */
export const TURNOVER_LIMIT_CENTS = 100_000_00;
/** 25.000 € in the year the business was founded. */
export const FOUNDING_YEAR_LIMIT_CENTS = 25_000_00;

export interface ThresholdAssessment {
  readonly receivedCents: Cents;
  readonly openCents: Cents;
  readonly thisInvoiceCents: Cents;
  readonly totalCents: Cents;
  readonly limitCents: Cents;
  readonly level: ThresholdLevel;
}

/**
 * Received turnover + open receivables + this invoice, against the limit of the year:
 * `near_80` from 80 %, `near_95` from 95 %, `exceeded` above the limit (R-KU-04, R-KU-07).
 */
export function assessThreshold(input: {
  readonly receivedCents: Cents;
  readonly openCents: Cents;
  readonly thisInvoiceCents: Cents;
  readonly isFoundingYear: boolean;
}): ThresholdAssessment {
  const totalCents = addCents(input.receivedCents, input.openCents, input.thisInvoiceCents);
  const limitCents = input.isFoundingYear ? FOUNDING_YEAR_LIMIT_CENTS : TURNOVER_LIMIT_CENTS;
  const share = BigInt(totalCents) * 100n;
  const limit = BigInt(limitCents);
  const level: ThresholdLevel =
    totalCents > limitCents
      ? 'exceeded'
      : share >= limit * 95n
        ? 'near_95'
        : share >= limit * 80n
          ? 'near_80'
          : 'ok';
  return {
    receivedCents: input.receivedCents,
    openCents: input.openCents,
    thisInvoiceCents: input.thisInvoiceCents,
    totalCents,
    limitCents,
    level,
  };
}
