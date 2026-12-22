// What the inbox puts on the worklist "Zu erledigen" (PLT-05): entries that wait
// for review, e-invoices with changed bank details nobody confirmed yet (also once finalized –
// the warning does not vanish silently), and a mailbox that could not be read. Counts only – no
// senders, no subjects, no IBANs.
import type { WorkItem } from '@billjack/contracts';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { getInboxAccount } from '../delivery/public.ts';
import * as repo from './repo.ts';

async function inboxItems(ctx: Ctx): Promise<WorkItem[]> {
  const items: WorkItem[] = [];
  const byState = await repo.countByState(ctx);
  const waiting = (byState.pending ?? 0) + (byState.draft ?? 0) + (byState.failed ?? 0);
  if (waiting > 0) {
    items.push({
      key: 'inbox.review:open',
      kind: 'inbox_review',
      severity: 'info',
      title:
        waiting === 1
          ? '1 Eingang wartet auf Prüfung'
          : `${String(waiting)} Eingänge warten auf Prüfung`,
      detail: 'Prüfe die Entwürfe aus dem Posteingang und schreibe sie fest oder verwirf sie.',
      href: '/receipts/inbox',
      count: waiting,
    });
  }
  const bankChecks = await repo.countOpenBankChecks(ctx);
  if (bankChecks > 0) {
    items.push({
      key: 'inbox.review:bank_check',
      kind: 'inbox_bank_check',
      severity: 'warning',
      title:
        bankChecks === 1
          ? '1 Rechnung nennt eine andere Bankverbindung als bisher'
          : `${String(bankChecks)} Rechnungen nennen eine andere Bankverbindung als bisher`,
      detail: 'Prüfe die Bankverbindung über einen zweiten Weg, bevor du zahlst.',
      href: '/receipts/inbox',
      count: bankChecks,
    });
  }
  const account = await getInboxAccount(ctx);
  const mailbox = account ? await repo.findMailbox(ctx, account.accountId) : null;
  if (mailbox?.enabled && mailbox.lastFailureKind !== null) {
    items.push({
      key: `inbox.review:fetch_failed:${mailbox.id}`,
      kind: 'inbox_fetch_failed',
      severity: 'warning',
      title: 'Der Posteingang konnte nicht abgerufen werden',
      detail: 'Prüfe die Zugangsdaten und Ordner des Postfachs.',
      href: '/settings/mail',
    });
  }
  return items;
}

export const inboxWorkItems = defineWorkItems({
  key: 'inbox.review',
  label: 'Posteingang',
  load: inboxItems,
});
