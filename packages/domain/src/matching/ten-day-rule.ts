// R-EUR-06, the ten-day rule (§ 11 Abs. 1 Satz 2, Abs. 2 Satz 2 EStG): a regularly recurring
// payment that is paid AND due between 22 December and 10 January counts in the year it belongs
// to economically. BillJack moves `recognizedOn` only when everything it needs is known –
// "recurring", the due day and the service day or period (R-BEL-09); otherwise nothing moves.
import { TEN_DAY_RULE_REASON } from '@billjack/contracts';

export interface TenDayRuleInput {
  /** The day the money flowed (booking day of the bank line). */
  readonly paidOn: string;
  readonly isRecurring: boolean;
  readonly dueDate: string | null;
  readonly serviceDate: string | null;
  readonly servicePeriodStart: string | null;
  readonly servicePeriodEnd: string | null;
}

export interface TenDayRuleResult {
  /** 31 December of the earlier or 1 January of the later year. */
  readonly recognizedOn: string;
  readonly reason: typeof TEN_DAY_RULE_REASON;
}

const yearOf = (date: string): number => Number(date.slice(0, 4));

/** The year of the turn of the year `date` lies in (22.12.–10.01.), or `null` outside of it. */
function windowYear(date: string): number | null {
  const monthDay = date.slice(5);
  if (monthDay >= '12-22') return yearOf(date);
  if (monthDay <= '01-10') return yearOf(date) - 1;
  return null;
}

/** The year the service belongs to; `null` if unknown or spread over both years. */
function economicYear(input: TenDayRuleInput): number | null {
  if (input.servicePeriodStart !== null && input.servicePeriodEnd !== null) {
    const start = yearOf(input.servicePeriodStart);
    return start === yearOf(input.servicePeriodEnd) ? start : null;
  }
  return input.serviceDate !== null ? yearOf(input.serviceDate) : null;
}

/**
 * The recognition day the ten-day rule demands, or `null` when it does not apply (not recurring,
 * not paid or not due around the turn of the year, service unknown, or already the right year).
 */
export function tenDayRule(input: TenDayRuleInput): TenDayRuleResult | null {
  if (!input.isRecurring || input.dueDate === null) return null;
  const turn = windowYear(input.paidOn);
  if (turn === null || windowYear(input.dueDate) !== turn) return null;
  const belongsTo = economicYear(input);
  const paidYear = yearOf(input.paidOn);
  if (belongsTo === null || belongsTo === paidYear) return null;
  if (belongsTo === turn && paidYear === turn + 1) {
    return { recognizedOn: `${String(turn)}-12-31`, reason: TEN_DAY_RULE_REASON };
  }
  if (belongsTo === turn + 1 && paidYear === turn) {
    return { recognizedOn: `${String(turn + 1)}-01-01`, reason: TEN_DAY_RULE_REASON };
  }
  return null;
}
