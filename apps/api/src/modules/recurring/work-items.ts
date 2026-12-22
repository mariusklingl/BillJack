// What recurring invoices put on the worklist "Zu erledigen" (PLT-05):
// everything `listAttention` reports (R-ABO-04, R-ABO-06). Reading only.
import type { RecurringAttentionItem, RecurringAttentionKind, WorkItem } from '@billjack/contracts';
import { germanDate } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { attentionItems } from './attention.ts';

const TEXT: Record<RecurringAttentionKind, { title: string; severity: WorkItem['severity'] }> = {
  run_due: { title: 'Eine Abo-Rechnung wartet darauf, erstellt zu werden', severity: 'warning' },
  run_failed: { title: 'Eine Abo-Rechnung konnte nicht erstellt werden', severity: 'urgent' },
  finalize_blocked: {
    title: 'Eine Abo-Rechnung blieb ein Entwurf, weil sie nicht festgeschrieben werden konnte',
    severity: 'warning',
  },
  send_blocked: {
    title: 'Eine Abo-Rechnung wurde festgeschrieben, aber nicht versendet',
    severity: 'warning',
  },
  caught_up: { title: 'Eine Abo-Rechnung wurde später als geplant erstellt', severity: 'info' },
  period_skipped: {
    title: 'Ein Abo-Termin wurde übersprungen, weil sein Zeitraum schon abgerechnet ist',
    severity: 'info',
  },
  backlog: {
    title: 'Für ein Abo sind mehr Termine offen, als auf einmal nachgeholt werden',
    severity: 'warning',
  },
};

function itemOf(entry: RecurringAttentionItem): WorkItem {
  const text = TEXT[entry.kind];
  return {
    key: `recurring.attention:${entry.kind}:${entry.runId ?? entry.templateId}`,
    kind: `recurring_${entry.kind}`,
    severity: text.severity,
    title: text.title,
    ...(entry.periodStart === null
      ? {}
      : { detail: `Zeitraum ab ${germanDate(entry.periodStart)}` }),
    href:
      entry.invoiceId !== null && entry.kind !== 'run_failed' && entry.kind !== 'period_skipped'
        ? `/invoices/${entry.invoiceId}`
        : `/recurring/${entry.templateId}`,
    ...(entry.periodStart === null ? {} : { dueDate: entry.periodStart }),
  };
}

export const recurringAttentionItems = defineWorkItems({
  key: 'recurring.attention',
  label: 'Abo-Rechnungen',
  load: async (ctx: Ctx) => (await attentionItems(ctx)).map(itemOf),
});
