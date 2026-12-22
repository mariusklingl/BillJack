// SCR-10: the overview. Everything on it comes from the server (the EÜR figures are the EÜR's own
// numbers, R-EUR-01); the page shows, it computes nothing. Order: what to do, the figures, the
// months, invoices, completeness, accounts, upcoming dates, the small-business guard.
import { type Dashboard, type SmallBusinessGuard, type ThresholdLevel } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { FileUp, Landmark, Plus } from 'lucide-react';
import { useApiClient } from '../../api/index.ts';
import {
  Amount,
  Banner,
  Button,
  Card,
  Chart,
  EmptyState,
  PageHeader,
  ProgressMeter,
  StatTile,
  StatTileRow,
  formatDate,
  formatMoney,
  type MeterState,
} from '../../ui/index.ts';
import { overviewOptions, workItemsOptions } from './api.ts';
import { AppLink } from './AppLink.tsx';
import { dashboardText } from './dashboard.messages.ts';
import { MONTH_LONG, MONTH_SHORT } from './months.ts';
import { ReserveCard } from '../tax-reserve/public.ts';
import { WorkList } from './WorkList.tsx';

const PREVIEW_ITEMS = 5;

const METER_STATE: Record<ThresholdLevel, MeterState> = {
  ok: 'under',
  near_80: 'near',
  near_95: 'near',
  exceeded: 'over',
};

const LEVEL_TEXT = {
  ok: 'guardLevelOk',
  near_80: 'guardLevelNear80',
  near_95: 'guardLevelNear95',
  exceeded: 'guardLevelExceeded',
} as const satisfies Record<ThresholdLevel, string>;

function profitLabel(cents: number): string {
  return cents < 0 ? dashboardText('loss') : dashboardText('profit');
}

function Figures({ data }: { readonly data: Dashboard }) {
  const month = data.month === null ? null : MONTH_LONG[data.month - 1];
  return (
    <div className="flex flex-col gap-6">
      <StatTileRow variant="divided" aria-label={dashboardText('yearLabel', { year: data.year })}>
        <StatTile
          size="lg"
          marker="income"
          label={dashboardText('income')}
          value={formatMoney(data.yearFigures.incomeCents)}
          sub={dashboardText('yearLabel', { year: data.year })}
        />
        <StatTile
          marker="expense"
          label={dashboardText('expense')}
          value={formatMoney(data.yearFigures.expenseCents)}
          sub={dashboardText('yearLabel', { year: data.year })}
        />
        <StatTile
          label={profitLabel(data.yearFigures.profitCents)}
          value={formatMoney(data.yearFigures.profitCents)}
          sub={dashboardText('figuresFromEuer', { year: data.year })}
        />
      </StatTileRow>
      {data.monthFigures && month ? (
        <StatTileRow
          variant="divided"
          aria-label={dashboardText('monthLabel', { month, year: data.year })}
        >
          <StatTile
            marker="income"
            label={dashboardText('income')}
            value={formatMoney(data.monthFigures.incomeCents)}
            sub={dashboardText('monthLabel', { month, year: data.year })}
          />
          <StatTile
            marker="expense"
            label={dashboardText('expense')}
            value={formatMoney(data.monthFigures.expenseCents)}
            sub={dashboardText('monthLabel', { month, year: data.year })}
          />
          <StatTile
            label={profitLabel(data.monthFigures.profitCents)}
            value={formatMoney(data.monthFigures.profitCents)}
            sub={dashboardText('monthLabel', { month, year: data.year })}
          />
        </StatTileRow>
      ) : null}
    </div>
  );
}

function MonthChart({ data }: { readonly data: Dashboard }) {
  const empty = data.months.income.every((v) => !v) && data.months.expense.every((v) => !v);
  return (
    <Chart
      title={dashboardText('chartTitle')}
      meta={dashboardText('chartMeta', { year: data.year })}
      state={empty ? 'empty' : 'ready'}
      emptyText={dashboardText('chartEmpty', { year: data.year })}
      months={MONTH_SHORT}
      {...(data.month === null ? {} : { currentIndex: data.month - 1 })}
      series={{
        income: data.months.income,
        expense: data.months.expense,
        profit: data.months.profit,
        totals: {
          income: data.yearFigures.incomeCents,
          expense: data.yearFigures.expenseCents,
          profit: data.yearFigures.profitCents,
        },
      }}
    />
  );
}

function Invoices({ data }: { readonly data: Dashboard }) {
  const { invoices } = data;
  return (
    <Card variant="section" title={dashboardText('invoicesTitle')}>
      <StatTileRow variant="divided">
        <StatTile
          label={dashboardText('invoicesOpen')}
          value={formatMoney(invoices.openCents)}
          sub={dashboardText('invoicesCount', { count: invoices.openCount })}
          href="/invoices?tab=open"
        />
        <StatTile
          label={dashboardText('invoicesOverdue')}
          value={formatMoney(invoices.overdueCents)}
          sub={dashboardText('invoicesCount', { count: invoices.overdueCount })}
          href="/invoices?tab=overdue"
        />
        <StatTile
          label={dashboardText('invoicesDrafts')}
          value={String(invoices.draftCount)}
          href="/invoices?tab=draft"
        />
      </StatTileRow>
    </Card>
  );
}

function Completeness({ data }: { readonly data: Dashboard }) {
  const { completeness } = data;
  const nothing =
    completeness.transactionsWithoutDocument === 0 && completeness.receiptsWithoutPayment === 0;
  return (
    <Card variant="section" title={dashboardText('completenessTitle')}>
      {nothing ? (
        <p className="m-0 text-muted">{dashboardText('completenessDone')}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {completeness.transactionsWithoutDocument > 0 ? (
            <li>
              <AppLink href="/allocation" className="text-accent-text">
                {dashboardText('transactionsWithout', {
                  count: completeness.transactionsWithoutDocument,
                })}
              </AppLink>
            </li>
          ) : null}
          {completeness.receiptsWithoutPayment > 0 ? (
            <li>
              <AppLink href="/allocation/lists" className="text-accent-text">
                {dashboardText('receiptsWithout', {
                  count: completeness.receiptsWithoutPayment,
                  amount: formatMoney(completeness.receiptsOpenCents),
                })}
              </AppLink>
            </li>
          ) : null}
        </ul>
      )}
    </Card>
  );
}

function Accounts({ data }: { readonly data: Dashboard }) {
  const { accounts, recentTransactions } = data;
  return (
    <Card
      variant="section"
      title={dashboardText('accountsTitle')}
      meta={
        accounts.items.length > 0 ? (
          <span className="text-meta text-muted">
            {dashboardText('accountsTotal')} <Amount value={accounts.totalCents} />
          </span>
        ) : undefined
      }
    >
      {accounts.items.length === 0 ? (
        <p className="m-0 text-muted">{dashboardText('accountsEmpty')}</p>
      ) : (
        <ul
          aria-label={dashboardText('accountsTitle')}
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {accounts.items.map((account) => (
            <li key={account.id} className="flex items-baseline justify-between gap-4">
              <span>{account.name}</span>
              <Amount value={account.balanceCents} />
            </li>
          ))}
        </ul>
      )}
      <h3 className="text-section mt-4 mb-2">{dashboardText('recentTitle')}</h3>
      {recentTransactions.length === 0 ? (
        <p className="m-0 text-muted">{dashboardText('recentEmpty')}</p>
      ) : (
        <ul
          aria-label={dashboardText('recentTitle')}
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {recentTransactions.map((transaction) => (
            <li key={transaction.id} className="flex items-baseline justify-between gap-4">
              <span className="min-w-0 break-words">
                <span className="text-muted">{formatDate(transaction.bookingDate)}</span>{' '}
                {transaction.counterpartyName ?? dashboardText('recentUnknown')}
              </span>
              <Amount value={transaction.amountCents} />
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 mb-0">
        <AppLink href="/bank" className="text-accent-text">
          {dashboardText('toBank')}
        </AppLink>
      </p>
    </Card>
  );
}

function Upcoming({ data }: { readonly data: Dashboard }) {
  return (
    <Card
      variant="section"
      title={dashboardText('upcomingTitle')}
      meta={
        <span className="text-meta text-muted">
          {dashboardText('upcomingMeta', { days: data.upcomingDays })}
        </span>
      }
    >
      {data.upcomingRecurring.length === 0 ? (
        <p className="m-0 text-muted">
          {dashboardText('upcomingEmpty', { days: data.upcomingDays })}
        </p>
      ) : (
        <ul
          aria-label={dashboardText('upcomingTitle')}
          className="m-0 flex list-none flex-col gap-1 p-0"
        >
          {data.upcomingRecurring.map((run) => (
            <li key={`${run.templateId}:${run.nextRunDate}`} className="flex justify-between gap-4">
              <AppLink
                href={`/recurring/${run.templateId}`}
                className="min-w-0 break-words text-accent-text"
              >
                {formatDate(run.nextRunDate)} ·{' '}
                {run.recipientName ?? dashboardText('upcomingUnknown')}
              </AppLink>
              <Amount value={run.grossCents} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Guard({ guard }: { readonly guard: SmallBusinessGuard }) {
  return (
    <Card
      variant="section"
      title={dashboardText('guardTitle', { year: guard.year })}
      meta={
        <span className="text-meta text-muted">
          {dashboardText('guardMeta', { amount: formatMoney(guard.turnoverCents) })}
        </span>
      }
    >
      <div className="flex flex-col gap-4">
        {guard.isFoundingYear ? (
          <p className="m-0 text-meta text-muted">{dashboardText('guardFoundingYear')}</p>
        ) : null}
        {guard.previousYearOverLimit ? (
          <Banner tone="warning" title={dashboardText('guardPreviousOver')} />
        ) : null}
        {guard.gauges.map((gauge) => {
          const label =
            gauge.kind === 'next_year'
              ? dashboardText('guardNextYear')
              : dashboardText('guardCurrentYear');
          return (
            <div key={gauge.kind} className="flex flex-col gap-1">
              <ProgressMeter
                label={label}
                value={guard.turnoverCents}
                limit={gauge.limitCents}
                state={METER_STATE[gauge.level]}
                valueLabel={dashboardText('guardValueLabel')}
                {...(gauge.projectedCents === null ? {} : { projection: gauge.projectedCents })}
              />
              <p className="m-0 text-meta text-muted">
                {dashboardText(LEVEL_TEXT[gauge.level])} ·{' '}
                {dashboardText('guardPercent', {
                  percent: gauge.percent,
                  limit: formatMoney(gauge.limitCents),
                })}
                {gauge.projectedCents === null
                  ? ''
                  : ` · ${dashboardText('guardProjection', { amount: formatMoney(gauge.projectedCents) })}`}
              </p>
            </div>
          );
        })}
      </div>
    </Card>
  );
}

function WorkPreview() {
  const client = useApiClient();
  const query = useQuery(workItemsOptions(client));
  const items = query.data?.items ?? [];
  // A failing worklist must not take the overview down: the block simply stays out.
  if (query.isPending || query.isError || items.length === 0) return null;
  const shown = items.slice(0, PREVIEW_ITEMS);
  return (
    <Card
      variant="section"
      title={dashboardText('workPreview')}
      meta={
        items.length > shown.length ? (
          <AppLink href="/work" className="text-meta text-accent-text">
            {dashboardText('workPreviewMore', { count: items.length })}
          </AppLink>
        ) : undefined
      }
    >
      <WorkList items={shown} label={dashboardText('workPreview')} />
    </Card>
  );
}

export function DashboardPage() {
  const client = useApiClient();
  const query = useQuery(overviewOptions(client));
  const data = query.data;

  const header = (
    <PageHeader
      title={dashboardText('overviewTitle')}
      subtitle={
        data ? dashboardText('overviewSubtitle', { date: formatDate(data.today) }) : undefined
      }
      aside={
        <div
          role="group"
          aria-label={dashboardText('quickActions')}
          className="flex flex-wrap gap-2"
        >
          <Button size="sm" asChild>
            <AppLink href="/invoices/new">
              <Plus aria-hidden /> {dashboardText('newInvoice')}
            </AppLink>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <AppLink href="/receipts">
              <FileUp aria-hidden /> {dashboardText('newReceipt')}
            </AppLink>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <AppLink href="/bank">
              <Landmark aria-hidden /> {dashboardText('importBank')}
            </AppLink>
          </Button>
        </div>
      }
    />
  );

  if (query.isError) {
    return (
      <div className="flex flex-col gap-6">
        {header}
        <EmptyState
          kind="error"
          title={dashboardText('errorTitle')}
          description={dashboardText('errorText')}
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                void query.refetch();
              }}
            >
              {dashboardText('retry')}
            </Button>
          }
        />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true">
        {header}
        <StatTileRow variant="divided" loading>
          <StatTile label={dashboardText('income')} value="" />
          <StatTile label={dashboardText('expense')} value="" />
          <StatTile label={dashboardText('profit')} value="" />
        </StatTileRow>
        <Chart
          title={dashboardText('chartTitle')}
          state="loading"
          months={MONTH_SHORT}
          series={{ income: [], expense: [] }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8">
      {header}
      <WorkPreview />
      <Figures data={data} />
      <MonthChart data={data} />
      <ReserveCard />
      {data.guard ? <Guard guard={data.guard} /> : null}
      <Invoices data={data} />
      <div className="grid gap-8 lg:grid-cols-2">
        <Completeness data={data} />
        <Upcoming data={data} />
      </div>
      <Accounts data={data} />
    </div>
  );
}
