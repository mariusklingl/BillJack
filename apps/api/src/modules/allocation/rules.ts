// Allocation rules (ALC-08): "counterparty / IBAN / text contains … → category or contact".
// Conditions and action are validated JSON with fixed operators (contract). `autoApply` books
// without asking and is allowed only for a direct booking on a category that allows it
// (R-ZUO-05). Rules are archived, never deleted – allocations point to them.
import {
  allocationEvents,
  ruleActionSchema,
  ruleConditionsSchema,
  type AllocationRule,
  type RuleCondition,
  type RuleDraft,
  type RuleInput,
} from '@billjack/contracts';
import { directionOf } from '@billjack/domain';
import { notFound, type Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import * as categories from '../categories/public.ts';
import * as contacts from '../contacts/public.ts';
import { loadTarget } from './documents.ts';
import { directNotAllowed, invalidField } from './errors.ts';
import * as repo from './repo.ts';

export function toRule(row: repo.RuleRow): AllocationRule {
  return {
    id: row.id,
    name: row.name,
    priority: row.priority,
    conditions: ruleConditionsSchema.parse(row.conditions),
    action: ruleActionSchema.parse(row.action),
    autoApply: row.autoApply,
    active: row.active,
    hitCount: row.hitCount,
    lastHitAt: row.lastHitAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The category or contact of the action must exist in this workspace; auto only where allowed. */
async function checkAction(ctx: Ctx, input: RuleInput): Promise<void> {
  if (input.action.kind === 'direct') {
    const category = await categories.getCategory(ctx, input.action.categoryId);
    if (!category || category.archivedAt !== null) {
      throw invalidField('action.categoryId', 'Unknown in this workspace');
    }
    if (input.autoApply && !category.allowsDirect) throw directNotAllowed();
    return;
  }
  const contact = await contacts.getContact(ctx, input.action.contactId);
  if (!contact) throw invalidField('action.contactId', 'Unknown in this workspace');
}

const valuesOf = (input: RuleInput): repo.RuleValues => ({
  name: input.name,
  priority: input.priority,
  conditions: input.conditions,
  action: input.action,
  autoApply: input.autoApply,
  active: input.active,
});

export async function listRules(ctx: Ctx): Promise<AllocationRule[]> {
  return (await repo.listRules(ctx)).map(toRule);
}

export async function getRule(ctx: Ctx, id: string): Promise<AllocationRule> {
  const row = await repo.findRule(ctx, id);
  if (!row || row.archivedAt !== null) throw notFound('Rule');
  return toRule(row);
}

export async function createRule(ctx: Ctx, input: RuleInput): Promise<AllocationRule> {
  await checkAction(ctx, input);
  const row = await repo.insertRule(ctx, valuesOf(input));
  await ctx.emit(
    allocationEvents.RuleCreated,
    { ruleId: row.id, autoApply: row.autoApply },
    { entity: { type: 'allocation_rule', id: row.id }, summary: 'Zuordnungsregel angelegt' },
  );
  return toRule(row);
}

export async function updateRule(ctx: Ctx, id: string, input: RuleInput): Promise<AllocationRule> {
  const row = await repo.findRule(ctx, id, { lock: true });
  if (!row || row.archivedAt !== null) throw notFound('Rule');
  await checkAction(ctx, input);
  await repo.updateRule(ctx, id, valuesOf(input));
  await ctx.emit(
    allocationEvents.RuleUpdated,
    { ruleId: id, autoApply: input.autoApply, active: input.active },
    {
      entity: { type: 'allocation_rule', id },
      summary: 'Zuordnungsregel geändert',
      diff: {
        autoApply: { from: row.autoApply, to: input.autoApply },
        active: { from: row.active, to: input.active },
      },
    },
  );
  return getRule(ctx, id);
}

/** `DELETE /allocation/rules/:id` – archives the rule; it stops applying, its history stays. */
export async function archiveRule(ctx: Ctx, id: string): Promise<void> {
  const row = await repo.findRule(ctx, id, { lock: true });
  if (!row || row.archivedAt !== null) throw notFound('Rule');
  await repo.updateRule(ctx, id, { archivedAt: ctx.clock.now(), active: false });
  await ctx.emit(
    allocationEvents.RuleArchived,
    { ruleId: id },
    { entity: { type: 'allocation_rule', id }, summary: 'Zuordnungsregel archiviert' },
  );
}

/**
 * `GET /allocation/allocations/:id/rule-draft` – "save this allocation as a rule" (ALC-08): the
 * IBAN of the bank line (or, without one, its counterparty) and the direction become the
 * conditions; the category or the contact of the document the action. Writes nothing.
 */
export async function ruleDraftFrom(ctx: Ctx, allocationId: string): Promise<RuleDraft> {
  const allocation = await repo.findAllocation(ctx, allocationId);
  if (!allocation) throw notFound('Allocation');
  if (allocation.transactionId === null) {
    throw invalidField('id', 'Only an allocation of a bank line can become a rule');
  }
  const line = await banking.getTransaction(ctx, allocation.transactionId);
  if (!line) throw notFound('Transaction');

  const conditions: RuleCondition[] = [];
  if (line.counterpartyIban !== null) {
    conditions.push({ field: 'counterparty_iban', op: 'is', value: line.counterpartyIban });
  } else if (line.counterpartyName !== null) {
    conditions.push({
      field: 'counterparty_name',
      op: 'contains',
      value: line.counterpartyName.trim().slice(0, 200),
    });
  }
  conditions.push({ field: 'direction', op: 'is', value: directionOf(line) });

  let action: RuleDraft['action'];
  if (allocation.categoryId !== null) {
    action = { kind: 'direct', categoryId: allocation.categoryId };
  } else {
    const type = allocation.invoiceId !== null ? 'invoice' : 'receipt';
    const doc = await loadTarget(ctx, {
      type,
      id: allocation.invoiceId ?? allocation.receiptId ?? '',
    });
    if (!doc?.contactId) {
      throw invalidField('id', 'The document has no contact a rule could point to');
    }
    action = { kind: 'contact', contactId: doc.contactId };
  }
  const name = (line.counterpartyName ?? line.counterpartyIban ?? 'Neue Regel').slice(0, 120);
  return {
    name,
    priority: 100,
    conditions: { all: conditions },
    action,
    autoApply: false,
    active: true,
  };
}
