// Allocation rules of the user (ALC-08): "counterparty / IBAN / text contains … → category or
// contact". Only fixed operators – contains, starts with, IBAN is, amount between, direction –
// never an expression or regular expression of the user.
import type { RuleCondition, RuleConditions } from '@billjack/contracts';
import { normalizeText } from './normalize.ts';

export interface RuleLine {
  /** Signed: + money in, − money out. */
  readonly amountCents: number;
  readonly counterpartyName: string | null;
  readonly counterpartyIban: string | null;
  readonly reference: string | null;
}

const compactIban = (value: string | null): string =>
  (value ?? '').replace(/\s+/g, '').toUpperCase();

export function conditionHolds(condition: RuleCondition, line: RuleLine): boolean {
  switch (condition.field) {
    case 'counterparty_name':
    case 'reference': {
      const text = normalizeText(
        condition.field === 'reference' ? line.reference : line.counterpartyName,
      );
      const needle = normalizeText(condition.value);
      if (needle === '') return false;
      return condition.op === 'contains' ? text.includes(needle) : text.startsWith(needle);
    }
    case 'counterparty_iban':
      return (
        line.counterpartyIban !== null &&
        compactIban(line.counterpartyIban) === compactIban(condition.value)
      );
    case 'amount': {
      const amount = Math.abs(line.amountCents);
      return amount >= condition.minCents && amount <= condition.maxCents;
    }
    case 'direction':
      return (line.amountCents > 0 ? 'in' : 'out') === condition.value;
  }
}

/** Every condition holds. */
export function ruleMatches(conditions: RuleConditions, line: RuleLine): boolean {
  return conditions.all.every((condition) => conditionHolds(condition, line));
}
