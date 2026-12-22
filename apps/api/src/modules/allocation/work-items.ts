// What allocation puts on the worklist "Zu erledigen" (PLT-05, DSH-06): bank
// lines nobody has allocated and receipts nobody has paid. Reading only.
import type { WorkItem } from '@billjack/contracts';
import { daysBetween, formatMoney, germanDate } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import * as banking from '../banking/public.ts';
import { isYearLocked, unallocatedTransactionSummary, unpaidReceipts } from './ledger.ts';

/**
 * R-GOBD-07: a cash movement is recorded day by day, a bank movement within ten days – from the
 * eleventh day after the booking a line without allocation is a warning.
 */
export const WARN_AFTER_DAYS = 10;

async function transactionItems(ctx: Ctx): Promise<WorkItem[]> {
  // Counted in the database: the list of open lines stops at 500.
  const { count, oldestBookingDate: oldest } = await unallocatedTransactionSummary(ctx, {});
  if (count === 0 || oldest === null) return [];
  const today = ctx.clock.today();
  return [
    {
      key: 'allocation.transactions',
      kind: 'transactions_unallocated',
      severity: daysBetween(oldest, today) > WARN_AFTER_DAYS ? 'warning' : 'info',
      title:
        count === 1
          ? 'Eine Zahlung ist noch keinem Beleg zugeordnet'
          : `${String(count)} Zahlungen sind noch keinem Beleg zugeordnet`,
      detail: `Älteste vom ${germanDate(oldest)}`,
      href: '/allocation',
      count,
    },
  ];
}

/**
 * R-EUR-05: an ignored income is no income in the EÜR. Per tax year that is still open (this one
 * and the one before), one entry with count and sum – so ignoring cannot make an income vanish.
 */
async function ignoredIncomeItems(ctx: Ctx): Promise<WorkItem[]> {
  const year = Number(ctx.clock.today().slice(0, 4));
  const items: WorkItem[] = [];
  for (const taxYear of [year, year - 1]) {
    if (await isYearLocked(ctx, taxYear)) continue;
    const { count, sumCents } = await banking.ignoredIncomeSummary(ctx, {
      from: `${String(taxYear)}-01-01`,
      to: `${String(taxYear)}-12-31`,
    });
    if (count === 0) continue;
    items.push({
      key: `allocation.ignored_income:${String(taxYear)}`,
      kind: 'transactions_ignored_income',
      severity: 'info',
      title:
        count === 1
          ? `${String(taxYear)}: ein ignorierter Geldeingang, ${formatMoney(sumCents)}`
          : `${String(taxYear)}: ${String(count)} ignorierte Geldeingänge, Summe ${formatMoney(sumCents)}`,
      detail:
        'Ignorierte Eingänge zählen nicht zur EÜR. Prüfe, ob sie wirklich nicht geschäftlich sind.',
      href: '/allocation?tab=ignored',
      count,
    });
  }
  return items;
}

async function receiptItems(ctx: Ctx): Promise<WorkItem[]> {
  const open = await unpaidReceipts(ctx, {});
  if (open.length === 0) return [];
  const overdue = open.filter((receipt) => receipt.isOverdue);
  const earliest = overdue
    .map((receipt) => receipt.dueDate)
    .filter((date): date is string => date !== null)
    .sort()[0];
  const cents = open.reduce((sum, receipt) => sum + receipt.openCents, 0);
  return [
    {
      key: 'allocation.receipts',
      kind: 'receipts_unpaid',
      severity: overdue.length > 0 ? 'warning' : 'info',
      title:
        open.length === 1
          ? 'Ein Beleg ist noch nicht bezahlt'
          : `${String(open.length)} Belege sind noch nicht bezahlt`,
      detail: `${formatMoney(cents)} offen${
        overdue.length > 0 ? `, davon ${String(overdue.length)} überfällig` : ''
      }`,
      href: '/allocation/lists',
      count: open.length,
      ...(earliest === undefined ? {} : { dueDate: earliest }),
    },
  ];
}

export const unallocatedTransactionItems = defineWorkItems({
  key: 'allocation.transactions',
  label: 'Zahlungen ohne Beleg',
  load: transactionItems,
});

export const ignoredIncomeWorkItems = defineWorkItems({
  key: 'allocation.ignored_income',
  label: 'Ignorierte Geldeingänge',
  load: ignoredIncomeItems,
});

export const unpaidReceiptItems = defineWorkItems({
  key: 'allocation.receipts',
  label: 'Belege ohne Zahlung',
  load: receiptItems,
});
