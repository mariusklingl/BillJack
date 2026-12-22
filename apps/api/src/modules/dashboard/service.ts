// The overview (DSH-01 … DSH-07). It owns no data and calculates nothing itself: income, expenses
// and profit come from the EÜR of the reports module (R-EUR-01) – the same code that answers
// `GET /reports/euer` – so overview and EÜR can never differ. Everything else is read from the
// module that owns it. Reading only; queries one after the other.
import {
  dashboardSchema,
  type Dashboard,
  type DashboardQuery,
  type PeriodFigures,
} from '@billjack/contracts';
import { assessSmallBusinessGuard, isFoundingYearIn } from '@billjack/domain';
import type { Ctx } from '../../kernel/index.ts';
import * as allocation from '../allocation/public.ts';
import * as banking from '../banking/public.ts';
import * as invoices from '../invoices/public.ts';
import * as recurring from '../recurring/public.ts';
import * as reports from '../reports/public.ts';
import * as settings from '../settings/public.ts';

/** DSH-07: how far ahead recurring invoices are listed. */
export const UPCOMING_DAYS = 30;
const UPCOMING_LIMIT = 10;
const RECENT_TRANSACTIONS = 5;

const figuresOf = (totals: {
  incomeCents: number;
  expenseCents: number;
  profitCents: number;
}): PeriodFigures => ({
  incomeCents: totals.incomeCents,
  expenseCents: totals.expenseCents,
  profitCents: totals.profitCents,
});

export async function overview(ctx: Ctx, query: DashboardQuery): Promise<Dashboard> {
  const today = ctx.clock.today();
  const currentYear = Number(today.slice(0, 4));
  const currentMonth = Number(today.slice(5, 7));
  const year = query.year ?? currentYear;
  const month = query.month ?? (year === currentYear ? currentMonth : null);

  // The EÜR figures (DSH-02): the year as the EÜR gives it, the months from one reading.
  const yearTotals = await reports.euerTotals(ctx, { year });
  const monthTotals = await reports.monthlyTotals(ctx, year);
  // Months that have not begun have no value (the chart shows a dash, not a zero).
  const begun = (index: number): boolean =>
    year < currentYear || (year === currentYear && index + 1 <= currentMonth);
  const series = (pick: (totals: (typeof monthTotals)[number]) => number) =>
    monthTotals.map((totals, index) => (begun(index) ? pick(totals) : null));
  const selected = month === null ? undefined : monthTotals[month - 1];

  const receivables = await invoices.receivablesOverview(ctx);

  // DSH-06: what has no counterpart yet.
  const openLines = await allocation.unallocatedTransactionSummary(ctx, {});
  const unpaid = await allocation.unpaidReceipts(ctx, {});

  // DSH-05: balances (the "private" account is no money of the business) and the latest lines.
  const accounts = (await banking.listPaymentAccountsReadOnly(ctx)).filter(
    (account) => account.kind !== 'private',
  );
  const recent = await banking.listRecentTransactions(ctx, RECENT_TRANSACTIONS);

  // DSH-07
  const upcoming = await recurring.listUpcoming(ctx, {
    days: UPCOMING_DAYS,
    limit: UPCOMING_LIMIT,
  });

  // DSH-04: only while the small-business regime applies; always for the running year.
  const status = await settings.getTaxStatusAt(ctx, today);
  let guard: Dashboard['guard'] = null;
  if (status?.regime === 'small_business') {
    const turnover = await reports.turnoverOfYears(ctx, currentYear);
    guard = assessSmallBusinessGuard({
      year: currentYear,
      today,
      turnoverCents: turnover.currentCents,
      previousYearTurnoverCents: turnover.previousCents,
      // R-KU-04: only the calendar year the marked entry starts in (the same rule as the check).
      isFoundingYear: isFoundingYearIn(status, currentYear),
    });
  }

  return dashboardSchema.parse({
    today,
    year,
    month,
    yearFigures: figuresOf(yearTotals),
    monthFigures: selected === undefined ? null : figuresOf(selected),
    months: {
      income: series((totals) => totals.incomeCents),
      expense: series((totals) => totals.expenseCents),
      profit: series((totals) => totals.profitCents),
    },
    invoices: {
      openCount: receivables.openCount,
      openCents: receivables.openCents,
      overdueCount: receivables.overdueCount,
      overdueCents: receivables.overdueCents,
      draftCount: receivables.draftCount,
    },
    completeness: {
      transactionsWithoutDocument: openLines.count,
      receiptsWithoutPayment: unpaid.length,
      receiptsOpenCents: unpaid.reduce((sum, receipt) => sum + receipt.openCents, 0),
    },
    accounts: {
      items: accounts.map((account) => ({
        id: account.id,
        name: account.name,
        kind: account.kind,
        balanceCents: account.balanceCents,
      })),
      totalCents: accounts.reduce((sum, account) => sum + account.balanceCents, 0),
    },
    recentTransactions: recent.map((line) => ({
      id: line.id,
      bookingDate: line.bookingDate,
      counterpartyName: line.counterpartyName,
      amountCents: line.amountCents,
    })),
    upcomingRecurring: upcoming,
    upcomingDays: UPCOMING_DAYS,
    guard,
  });
}
