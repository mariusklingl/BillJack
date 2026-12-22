// The editable shape of a rule in the dialog: one row per condition with text fields, turned into
// the contract's `RuleInput` on save. Validation here only explains; the server checks again.
import {
  ibanSchema,
  ruleInputSchema,
  type RuleAction,
  type RuleCondition,
  type RuleInput,
  type Transaction,
} from '@billjack/contracts';
import { allocationText } from './allocation.messages.ts';

export type ConditionRow =
  | {
      key: string;
      field: 'counterparty_name' | 'reference';
      op: 'contains' | 'starts_with';
      value: string;
    }
  | { key: string; field: 'counterparty_iban'; value: string }
  | { key: string; field: 'amount'; minCents: number | null; maxCents: number | null }
  | { key: string; field: 'direction'; value: 'in' | 'out' };

export type RuleFormState = {
  name: string;
  priority: number;
  rows: ConditionRow[];
  action: RuleAction | null;
  autoApply: boolean;
  active: boolean;
};

let counter = 0;
export const newRowKey = (): string => {
  counter += 1;
  return `c${String(counter)}`;
};

export function rowsOf(conditions: readonly RuleCondition[]): ConditionRow[] {
  return conditions.map((condition): ConditionRow => {
    const key = newRowKey();
    switch (condition.field) {
      case 'counterparty_name':
      case 'reference':
        return { key, field: condition.field, op: condition.op, value: condition.value };
      case 'counterparty_iban':
        return { key, field: 'counterparty_iban', value: condition.value };
      case 'amount':
        return { key, field: 'amount', minCents: condition.minCents, maxCents: condition.maxCents };
      case 'direction':
        return { key, field: 'direction', value: condition.value };
    }
  });
}

export const emptyRow = (): ConditionRow => ({
  key: newRowKey(),
  field: 'counterparty_name',
  op: 'contains',
  value: '',
});

/** The rule a bank line suggests: its IBAN (or name) and its direction. */
export function stateFromLine(line: Transaction): RuleFormState {
  const rows: ConditionRow[] = [];
  const iban = line.counterpartyIban?.replace(/\s+/g, '') ?? '';
  if (ibanSchema.safeParse(iban).success) {
    rows.push({ key: newRowKey(), field: 'counterparty_iban', value: iban });
  } else if (line.counterpartyName) {
    rows.push({
      key: newRowKey(),
      field: 'counterparty_name',
      op: 'contains',
      value: line.counterpartyName,
    });
  } else {
    rows.push(emptyRow());
  }
  rows.push({
    key: newRowKey(),
    field: 'direction',
    value: line.amountCents > 0 ? 'in' : 'out',
  });
  return {
    name: line.counterpartyName ?? '',
    priority: 100,
    rows,
    action: null,
    autoApply: false,
    active: true,
  };
}

export function stateFromRule(
  rule: Pick<RuleInput, 'name' | 'priority' | 'conditions' | 'action' | 'autoApply' | 'active'>,
): RuleFormState {
  return {
    name: rule.name,
    priority: rule.priority,
    rows: rowsOf(rule.conditions.all),
    action: rule.action,
    autoApply: rule.autoApply,
    active: rule.active,
  };
}

/** What is wrong, per part of the form; empty = fine. */
export type RuleProblems = {
  name?: string;
  rows: Record<string, string>;
  action?: string;
  general?: string;
};

export function validate(state: RuleFormState, hasCategoryChoice: boolean): RuleProblems {
  const problems: RuleProblems = { rows: {} };
  if (state.name.trim() === '') problems.name = allocationText('ruleNeedName');
  if (state.rows.length === 0) problems.general = allocationText('ruleNeedCondition');
  for (const row of state.rows) {
    if (row.field === 'counterparty_name' || row.field === 'reference') {
      if (row.value.trim() === '') problems.rows[row.key] = allocationText('ruleNeedValue');
    } else if (row.field === 'counterparty_iban') {
      if (!ibanSchema.safeParse(row.value.replace(/\s+/g, '')).success) {
        problems.rows[row.key] = allocationText('ruleNeedIban');
      }
    } else if (row.field === 'amount') {
      if (row.minCents === null || row.maxCents === null) {
        problems.rows[row.key] = allocationText('ruleNeedAmount');
      } else if (row.maxCents < row.minCents) {
        problems.rows[row.key] = allocationText('ruleAmountOrder');
      }
    }
  }
  if (state.action === null || (state.action.kind === 'direct' && !hasCategoryChoice)) {
    problems.action = allocationText('ruleNeedCategory');
  }
  return problems;
}

export const hasProblems = (problems: RuleProblems): boolean =>
  problems.name !== undefined ||
  problems.action !== undefined ||
  problems.general !== undefined ||
  Object.keys(problems.rows).length > 0;

function conditionOf(row: ConditionRow): RuleCondition | null {
  switch (row.field) {
    case 'counterparty_name':
    case 'reference':
      return { field: row.field, op: row.op, value: row.value.trim() };
    case 'counterparty_iban':
      return { field: 'counterparty_iban', op: 'is', value: row.value.replace(/\s+/g, '') };
    case 'amount':
      return row.minCents === null || row.maxCents === null
        ? null
        : { field: 'amount', op: 'between', minCents: row.minCents, maxCents: row.maxCents };
    case 'direction':
      return { field: 'direction', op: 'is', value: row.value };
  }
}

/** The request body, or `null` when the contract does not accept the state. */
export function toInput(state: RuleFormState): RuleInput | null {
  if (state.action === null) return null;
  const all = state.rows.map(conditionOf);
  if (all.some((condition) => condition === null)) return null;
  const parsed = ruleInputSchema.safeParse({
    name: state.name.trim(),
    priority: state.priority,
    conditions: { all },
    action: state.action,
    autoApply: state.autoApply,
    active: state.active,
  });
  return parsed.success ? parsed.data : null;
}

/** A new rule from the rules page: one empty condition, no action yet. */
export const emptyRuleState = (): RuleFormState => ({
  name: '',
  priority: 100,
  rows: [emptyRow()],
  action: null,
  autoApply: false,
  active: true,
});
