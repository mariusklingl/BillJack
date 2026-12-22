// What dunning puts on the worklist "Zu erledigen" (PLT-05, R-MAHN-01): one entry when a
// reminder or dunning letter is due. The overdue invoices themselves are listed by the invoices
// module; this entry leads to the page where the letters are written. Nothing is written or sent.
import type { WorkItem } from '@billjack/contracts';
import { formatMoney } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { listDunnableInvoices } from './public.ts';

async function dueItems(ctx: Ctx): Promise<WorkItem[]> {
  const due = await listDunnableInvoices(ctx);
  const first = due[0];
  if (first === undefined) return [];
  const openCents = due.reduce((sum, candidate) => sum + candidate.openCents, 0);
  return [
    {
      key: 'dunning.due',
      kind: 'dunning_due',
      severity: 'warning',
      title:
        due.length === 1
          ? `Rechnung ${first.number}: Zahlungserinnerung oder Mahnung fällig`
          : `${String(due.length)} Rechnungen: Zahlungserinnerung oder Mahnung fällig`,
      detail: `${formatMoney(openCents)} offen`,
      href: '/dunning',
      dueDate: first.dueDate,
      count: due.length,
    },
  ];
}

export const dueDunningItems = defineWorkItems({
  key: 'dunning.due',
  label: 'Fällige Mahnungen',
  load: dueItems,
});
