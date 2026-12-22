// The worklist entries of the module (`public.ts` `listAttention`, `GET /recurring/attention`).
import type { RecurringAttentionItem } from '@billjack/contracts';
import type { Ctx } from '../../kernel/index.ts';
import * as repo from './repo.ts';

function itemOf(run: repo.RunRow): RecurringAttentionItem {
  const kind =
    run.status === 'due'
      ? 'run_due'
      : run.status === 'failed'
        ? 'run_failed'
        : run.status === 'skipped'
          ? 'period_skipped'
          : (run.issue ?? 'caught_up');
  return {
    kind,
    templateId: run.templateId,
    runId: run.id,
    periodStart: run.periodStart,
    invoiceId: run.invoiceId,
    errorCode: run.errorCode,
  };
}

export async function attentionItems(ctx: Ctx): Promise<RecurringAttentionItem[]> {
  const items = (await repo.attentionRuns(ctx)).map(itemOf);
  for (const templateId of await repo.backlogTemplateIds(ctx, ctx.clock.today())) {
    items.push({
      kind: 'backlog',
      templateId,
      runId: null,
      periodStart: null,
      invoiceId: null,
      errorCode: null,
    });
  }
  return items;
}
