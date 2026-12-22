// What invoices put on the worklist "Zu erledigen" (PLT-05): invoices past
// their due date, drafts that wait to be finalized, and a total turnover received above the
// small-business limit (R-KU-07). Reading only.
import type { WorkItem } from '@billjack/contracts';
import { assessThreshold, daysBetween, formatMoney, isFoundingYearIn } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { getTaxStatusAt } from '../settings/public.ts';
import { openInvoices } from './list.ts';
import * as repo from './repo.ts';
import { limitTurnover } from './turnover.ts';

/** Individual entries before the rest is folded into one. */
const MAX_INDIVIDUAL = 25;
/** From this many days after the due date an overdue invoice is urgent. */
const URGENT_AFTER_DAYS = 30;

async function overdueItems(ctx: Ctx): Promise<WorkItem[]> {
  const today = ctx.clock.today();
  const overdue = (await openInvoices(ctx, { kind: 'invoice' })).filter(
    (invoice) => invoice.isOverdue,
  );
  const items: WorkItem[] = overdue.slice(0, MAX_INDIVIDUAL).map((invoice): WorkItem => {
    const days = invoice.dueDate === null ? 0 : daysBetween(invoice.dueDate, today);
    const who = invoice.recipientName === null ? '' : `${invoice.recipientName} · `;
    return {
      key: `invoices.overdue:${invoice.id}`,
      kind: 'invoice_overdue',
      severity: days >= URGENT_AFTER_DAYS ? 'urgent' : 'warning',
      title:
        invoice.number === null
          ? 'Eine Rechnung ist überfällig'
          : `Rechnung ${invoice.number} ist überfällig`,
      // The due date travels in `dueDate` – the list shows it on a line of its own.
      detail: `${who}${formatMoney(invoice.openCents)} offen`,
      href: `/invoices/${invoice.id}`,
      ...(invoice.dueDate === null ? {} : { dueDate: invoice.dueDate }),
    };
  });
  const rest = overdue.slice(MAX_INDIVIDUAL);
  if (rest.length > 0) {
    items.push({
      key: 'invoices.overdue:more',
      kind: 'invoice_overdue_more',
      severity: 'warning',
      title: `${String(rest.length)} weitere Rechnungen sind überfällig`,
      href: '/invoices?tab=overdue',
      count: rest.length,
    });
  }
  return items;
}

async function draftItems(ctx: Ctx): Promise<WorkItem[]> {
  const drafts = (await repo.summary(ctx, { kind: 'invoice', words: [] }, ctx.clock.today())).counts
    .draft;
  if (drafts === 0) return [];
  return [
    {
      key: 'invoices.drafts',
      kind: 'invoice_drafts',
      severity: 'info',
      title:
        drafts === 1
          ? 'Ein Rechnungsentwurf wartet auf dich'
          : `${String(drafts)} Rechnungsentwürfe warten auf dich`,
      href: '/invoices?tab=draft',
      count: drafts,
    },
  ];
}

/**
 * R-KU-07: the payments received this year (R-KU-06) passed the limit while the tax status still
 * says small business. BillJack does not change the status itself – the entry stays until the
 * person has looked at it and recorded the new status in the settings.
 */
async function turnoverLimitItems(ctx: Ctx): Promise<WorkItem[]> {
  const today = ctx.clock.today();
  const status = await getTaxStatusAt(ctx, today);
  if (status?.regime !== 'small_business') return [];
  const year = Number(today.slice(0, 4));
  const { receivedCents } = await limitTurnover(ctx, year);
  const { limitCents, level } = assessThreshold({
    receivedCents,
    openCents: 0,
    thisInvoiceCents: 0,
    isFoundingYear: isFoundingYearIn(status, year),
  });
  if (level !== 'exceeded') return [];
  return [
    {
      key: `invoices.turnover_limit:${String(year)}`,
      kind: 'turnover_limit_exceeded',
      severity: 'urgent',
      title: 'Umsatzgrenze überschritten – Steuerstatus prüfen',
      detail: `Vereinnahmt ${String(year)}: ${formatMoney(receivedCents)} bei einer Grenze von ${formatMoney(limitCents)}`,
      href: '/settings/tax-status',
    },
  ];
}

export const overdueInvoiceItems = defineWorkItems({
  key: 'invoices.overdue',
  label: 'Überfällige Rechnungen',
  load: overdueItems,
});

export const draftInvoiceItems = defineWorkItems({
  key: 'invoices.drafts',
  label: 'Rechnungsentwürfe',
  load: draftItems,
});

export const turnoverLimitWorkItems = defineWorkItems({
  key: 'invoices.turnover_limit',
  label: 'Umsatzgrenze',
  load: turnoverLimitItems,
});
