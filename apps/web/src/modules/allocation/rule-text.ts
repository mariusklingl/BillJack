// A rule in words for the list: "Name enthält „xyz“ und Eingang" → "Direkt als Bankgebühren".
import type { AllocationRule, Category, RuleCondition } from '@billjack/contracts';
import { formatMoney } from '../../ui/index.ts';
import { allocationText } from './allocation.messages.ts';

export function conditionText(condition: RuleCondition): string {
  switch (condition.field) {
    case 'counterparty_name':
    case 'reference':
      return allocationText(condition.field === 'reference' ? 'condReference' : 'condName', {
        op: allocationText(condition.op === 'contains' ? 'condOpContains' : 'condOpStartsWith'),
        value: condition.value,
      });
    case 'counterparty_iban':
      return allocationText('condIban', { value: condition.value });
    case 'amount':
      return allocationText('condAmount', {
        from: formatMoney(condition.minCents),
        to: formatMoney(condition.maxCents),
      });
    case 'direction':
      return allocationText(condition.value === 'in' ? 'condDirectionIn' : 'condDirectionOut');
  }
}

export const conditionsText = (rule: Pick<AllocationRule, 'conditions'>): string =>
  rule.conditions.all.map(conditionText).join(` ${allocationText('ruleAnd')} `);

export function actionText(
  rule: Pick<AllocationRule, 'action'>,
  categories: ReadonlyMap<string, Category>,
): string {
  if (rule.action.kind === 'contact') return allocationText('actionContactRule');
  const category = categories.get(rule.action.categoryId);
  return category
    ? allocationText('actionCategoryNamed', { name: category.name })
    : allocationText('actionCategoryUnknown');
}
