// § 13b UStG (R-KU-09): a service bought from abroad without German VAT. The buyer owes the tax
// even in the small-business regime; there is no input tax deduction.
//
// When the tax arises decides the period it is declared in:
// - a company in another EU country (§ 13b Abs. 1, `eu`): at the end of the period in which the
//   service was carried out – the period of the service day;
// - a company in a third country (§ 13b Abs. 2 Nr. 1, `third_country`): when the invoice is
//   issued, at the latest at the end of the month after the service – the earlier of the two.
// The base is the EUR amount; for a receipt in foreign currency the amount converted with the
// monthly average rate of the BMF for the month of the service (§ 16 Abs. 6 UStG, R-BEL-05). What
// is missing is not calculated silently: the result names what it had to assume.
import {
  REVERSE_CHARGE_TAX_RATE_BP,
  type Cents,
  type ReverseChargeAssumption,
} from '@billjack/contracts';
import { divideRoundHalfUp } from '../money/money.ts';

export interface ReverseChargeInput {
  readonly kind: 'eu' | 'third_country';
  /** The EUR amount of the receipt (sum of the items). */
  readonly grossCents: Cents;
  /** The receipt is in foreign currency (it has an original amount). */
  readonly foreignCurrency: boolean;
  /** For a foreign currency: the base converted with the BMF monthly rate; `null` = not entered. */
  readonly baseInputCents: Cents | null;
  /** The service day – for a service period its last day; `null` if not known. */
  readonly serviceDay: string | null;
  /** The day the invoice was issued (the receipt date); `null` if not known. */
  readonly invoiceDate: string | null;
}

export interface ReverseChargeResult {
  readonly baseCents: Cents;
  readonly taxCents: Cents;
  /** The calendar quarter the tax arises in, `2027-Q2`. */
  readonly period: string;
  /** The day the tax arises on (§ 13b Abs. 1 / Abs. 2 Nr. 1). */
  readonly taxPointDate: string;
  /** What had to be assumed – shown with the result. */
  readonly assumptions: readonly ReverseChargeAssumption[];
}

const DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

function checkDay(value: string | null, name: string): void {
  if (value === null) return;
  const match = DAY.exec(value);
  const month = Number(match?.[2]);
  const day = Number(match?.[3]);
  if (match === null || !(month >= 1 && month <= 12) || !(day >= 1 && day <= 31)) {
    throw new RangeError(`${name} must be a date like 2027-05-14`);
  }
}

/** The last day of the month after the month of `day`: `2027-09-30` → `2027-10-31`. */
export function endOfFollowingMonth(day: string): string {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  // Day 0 of the month after next is the last day of the following month.
  return new Date(Date.UTC(year, month + 1, 0)).toISOString().slice(0, 10);
}

/** The calendar quarter of a day: `2027-05-14` → `2027-Q2`. */
export function quarterOf(day: string): string {
  return `${day.slice(0, 4)}-Q${String(Math.ceil(Number(day.slice(5, 7)) / 3))}`;
}

/** The day the tax arises on and what had to be assumed for it. */
function taxPoint(input: ReverseChargeInput): {
  day: string;
  assumptions: ReverseChargeAssumption[];
} {
  const { serviceDay, invoiceDate } = input;
  if (serviceDay === null && invoiceDate === null) {
    throw new RangeError('§ 13b needs the service day or the invoice date');
  }
  if (serviceDay === null) {
    return { day: invoiceDate ?? '', assumptions: ['service_date_missing'] };
  }
  if (input.kind === 'eu') return { day: serviceDay, assumptions: [] };
  const latest = endOfFollowingMonth(serviceDay);
  if (invoiceDate === null) return { day: latest, assumptions: ['invoice_date_missing'] };
  return { day: invoiceDate < latest ? invoiceDate : latest, assumptions: [] };
}

/** Base, 19 % tax (rounded commercially), period and assumptions – see the file header. */
export function reverseChargeResult(input: ReverseChargeInput): ReverseChargeResult {
  if (!Number.isSafeInteger(input.grossCents) || input.grossCents < 0) {
    throw new RangeError('grossCents must be a non-negative safe integer');
  }
  if (
    input.baseInputCents !== null &&
    (!Number.isSafeInteger(input.baseInputCents) || input.baseInputCents < 0)
  ) {
    throw new RangeError('baseInputCents must be a non-negative safe integer');
  }
  checkDay(input.serviceDay, 'serviceDay');
  checkDay(input.invoiceDate, 'invoiceDate');

  const point = taxPoint(input);
  const assumptions = [...point.assumptions];
  let baseCents = input.grossCents;
  if (input.foreignCurrency) {
    if (input.baseInputCents === null) assumptions.push('exchange_rate_estimated');
    else baseCents = input.baseInputCents;
  }
  return {
    baseCents,
    taxCents: Number(
      divideRoundHalfUp(BigInt(baseCents) * BigInt(REVERSE_CHARGE_TAX_RATE_BP), 10_000n),
    ),
    period: quarterOf(point.day),
    taxPointDate: point.day,
    assumptions,
  };
}
