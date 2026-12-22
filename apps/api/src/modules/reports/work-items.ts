// What reports put on the worklist "Zu erledigen" (PLT-05, RPT-06, R-FRIST-01):
// the year-end closing of the year that just ended and, in December, the one that is ending. The
// full check is on the page `/reports/year-end`; here only: is it closed, is there anything to
// close, how long until the filing day. A closed year keeps an entry until its filing day –
// closing in BillJack is not filing in ELSTER. Reading only.
import type { WorkItem } from '@billjack/contracts';
import { daysBetween, germanDate } from '@billjack/domain';
import { defineWorkItems, type Ctx } from '../../kernel/index.ts';
import { euerReport } from './euer.ts';
import { filingDeadline } from './public.ts';
import * as repo from './repo.ts';

const hasBookings = async (ctx: Ctx, year: number): Promise<boolean> => {
  const { totals } = await euerReport(ctx, { year });
  return totals.incomeCents !== 0 || totals.expenseCents !== 0;
};

async function yearEndItems(ctx: Ctx): Promise<WorkItem[]> {
  const today = ctx.clock.today();
  const year = Number(today.slice(0, 4));
  const items: WorkItem[] = [];

  const previous = year - 1;
  if (previous >= 2020) {
    const closed = (await repo.findSnapshot(ctx, previous)) !== null;
    const deadline = filingDeadline(previous);
    const days = daysBetween(today, deadline.date);
    const severity = days <= 0 ? 'urgent' : days <= 60 ? 'warning' : 'info';
    // R-FRIST-01: the day holds without a tax adviser only (with one, later); it is named so.
    if (!closed && (await hasBookings(ctx, previous))) {
      items.push({
        key: `reports.year_end:${String(previous)}`,
        kind: 'year_end_open',
        severity,
        title: `Der Jahresabschluss ${String(previous)} steht noch aus`,
        detail:
          days < 0
            ? `Die Frist ohne Steuerberatung für die Anlage EÜR war der ${germanDate(deadline.date)}.`
            : `Frist ohne Steuerberatung für die Anlage EÜR: ${germanDate(deadline.date)}`,
        href: '/reports/year-end',
        dueDate: deadline.date,
      });
    } else if (closed && days >= 0) {
      // Closing in BillJack is not filing: the entry stays until the filing day.
      items.push({
        key: `reports.filing:${String(previous)}`,
        kind: 'euer_filing_due',
        severity,
        title: `Anlage EÜR ${String(previous)} abgeben`,
        detail: `Das Jahr ist abgeschlossen; die Abgabe in ELSTER machst du selbst. Frist ohne Steuerberatung: ${germanDate(deadline.date)}`,
        href: '/reports/elster',
        dueDate: deadline.date,
      });
    }
  }

  if (today.slice(5, 7) === '12' && (await repo.findSnapshot(ctx, year)) === null) {
    if (await hasBookings(ctx, year)) {
      items.push({
        key: `reports.year_end:${String(year)}`,
        kind: 'year_end_coming',
        severity: 'info',
        title: `Das Jahr ${String(year)} geht zu Ende – bereite den Jahresabschluss vor`,
        detail: 'Ordne alle Zahlungen zu und prüfe offene Belege und Entwürfe.',
        href: '/reports/year-end',
      });
    }
  }
  return items;
}

export const yearEndItemSource = defineWorkItems({
  key: 'reports.year_end',
  label: 'Jahresabschluss und Fristen',
  load: yearEndItems,
});
