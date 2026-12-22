// What delivery puts on the worklist "Zu erledigen" (PLT-05): mails that could
// not be delivered and were not sent again. Reading only; no addresses and no texts.
import type { WorkItem } from '@billjack/contracts';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { listFailedMessages } from './public.ts';

async function failedItems(ctx: Ctx): Promise<WorkItem[]> {
  return (await listFailedMessages(ctx)).map((message): WorkItem => ({
    key: `delivery.failed:${message.id}`,
    kind: 'mail_failed',
    severity: 'urgent',
    title: 'Eine Rechnung konnte nicht per E-Mail zugestellt werden',
    detail: 'Prüfe die Adresse und sende die Rechnung erneut.',
    href: `/invoices/${message.entity.id}`,
    ...(message.failedAt === null ? {} : { dueDate: message.failedAt.slice(0, 10) }),
  }));
}

export const failedMailItems = defineWorkItems({
  key: 'delivery.failed',
  label: 'Fehlgeschlagene E-Mails',
  load: failedItems,
});
