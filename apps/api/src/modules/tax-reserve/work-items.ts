// What the tax reserve puts on the worklist "Zu erledigen" (R-FRIST-02): one
// entry per prepayment of the running year – and of the year before, while unpaid – that is not
// paid yet, from 14 days before its date
// (`info`), from 3 days `warning`, after the date `urgent`. Only while the reserve is switched on
// and a notice of the year is entered; the amount is the one of the notice. Reading only.
import type { WorkItem } from '@billjack/contracts';
import { formatMoney, prepaymentReminder } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { activeRate, prepaymentStanding } from './service.ts';

/** "10.06." of an ISO day. */
const dayAndMonth = (day: string): string => `${day.slice(8, 10)}.${day.slice(5, 7)}.`;
/** "10.12.2026" of an ISO day. */
const dayMonthYear = (day: string): string => `${dayAndMonth(day)}${day.slice(0, 4)}`;

export async function prepaymentItems(ctx: Ctx): Promise<WorkItem[]> {
  if ((await activeRate(ctx)) === null) return [];
  const today = ctx.clock.today();
  const year = Number(today.slice(0, 4));
  const { current, previous } = await prepaymentStanding(ctx, year);
  const items: WorkItem[] = [];
  // R-FRIST-02: what the previous year's notice left unpaid stays on the list
  // after the turn of the year – the fourth quarter above all – until payments cover it.
  for (const [taxYear, prepayments] of [
    [year - 1, previous],
    [year, current],
  ] as const) {
    if (!prepayments) continue;
    for (const quarter of prepayments.quarters) {
      if (quarter.paid) continue;
      const severity = prepaymentReminder(today, quarter.dueDate);
      if (severity === null) continue;
      const date = taxYear === year ? dayAndMonth(quarter.dueDate) : dayMonthYear(quarter.dueDate);
      items.push({
        key: `tax-reserve.prepayments:${String(taxYear)}-Q${String(quarter.quarter)}`,
        kind: 'tax_prepayment_due',
        severity,
        title: `Einkommensteuer-Vorauszahlung${taxYear === year ? '' : ` ${String(taxYear)}`} Q${String(quarter.quarter)} fällig am ${date} – ${formatMoney(quarter.amountCents)} laut deinem Bescheid`,
        detail:
          'Als bezahlt gilt sie, sobald deine Zahlungen auf „Einkommensteuer / Vorauszahlung (privat)“ die Beträge bis zu diesem Termin erreichen. Zahlungen gehen zuerst an das, was aus dem Vorjahr noch offen ist.',
        href: '/settings/tax',
        dueDate: quarter.dueDate,
      });
    }
  }
  return items;
}

export const prepaymentItemSource = defineWorkItems({
  key: 'tax-reserve.prepayments',
  label: 'Einkommensteuer-Vorauszahlungen',
  load: prepaymentItems,
});
