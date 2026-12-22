// SCR-50: the EÜR of a year, quarter or month – four blocks (income, expense, result, Entnahmen
// and Einlagen) with line, code, label, bookings and amount. Every line opens its bookings
// (drill-down); their sum is the line. A closed year shows the stored state.
import type { EuerLineResult, EuerReport } from '@billjack/contracts';
import { EUER_POSITIONS } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Download, FileText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isApiError, useApiClient } from '../../api/index.ts';
import {
  Amount,
  Banner,
  Button,
  Card,
  DataTable,
  DataTableSub,
  EmptyState,
  KeyValueList,
  ListPage,
  PageHeader,
  PageHeaderStats,
  formatDate,
  formatMoney,
  type DataTableColumn,
} from '../../ui/index.ts';
import { euerCsvPath, euerOptions, euerPdfPath } from './api.ts';
import { EntriesSheet, type OpenLine } from './EntriesSheet.tsx';
import { PeriodControls, usePeriod } from './period.tsx';
import { reportText } from './reports.messages.ts';

const SECTIONS = [
  ['income', 'sectionIncome'],
  ['expense', 'sectionExpense'],
  ['result', 'sectionResult'],
  ['private', 'sectionPrivate'],
] as const;

const getRowId = (row: EuerLineResult) => String(row.lineNo);

/** Lines worth showing: sums, values, and Entnahmen/Einlagen always (R-EUR-04). */
const shown = (line: EuerLineResult) =>
  line.kind === 'sum' ||
  line.section === 'private' ||
  line.valueCents !== 0 ||
  line.nonDeductibleCents !== 0;

export function ProfitAmount({ cents }: { readonly cents: number }) {
  return (
    <span className="inline-flex items-baseline gap-1">
      <Amount value={cents} size="strong" />
      {cents < 0 ? <span className="text-muted">{reportText('loss')}</span> : null}
    </span>
  );
}

export function SchemaBanner({ report }: { readonly report: EuerReport }) {
  if (report.schema.verified && !report.schema.fallback) return null;
  return (
    <Banner tone="warning" title={reportText('unverifiedTitle')}>
      {report.schema.fallback
        ? reportText('fallbackText', { year: report.taxYear, schemaYear: report.schema.taxYear })
        : reportText('unverifiedText')}
    </Banner>
  );
}

/**
 * The bridge from the money of the period to the profit (R-GOBD-02): every
 * allocated payment (by the day it counts, R-EUR-01) plus or minus what is not profit, plus
 * what counts without money. Lines that are 0 are left out, except start and result.
 */
export function reconciliationItems(report: EuerReport) {
  const r = report.reconciliation;
  const steps: ReadonlyArray<readonly [Parameters<typeof reportText>[0], number]> = [
    ['reconWithdrawals', r.withdrawalFlowCents],
    ['reconDeposits', -r.depositFlowCents],
    ['reconNeutral', -r.neutralCents],
    ['reconPrivateUse', -r.privateUseCents],
    ['reconUnassigned', -r.unassignedCents],
    ['reconNonCashIncome', r.nonCashIncomeCents],
    ['reconNonCashExpense', -r.nonCashExpenseCents],
    // R-EUR-10: what was paid but is not deductible stays in the profit.
    ['reconNonDeductible', report.totals.profitCents - (r.incomeCents - r.expenseCents)],
  ];
  return [
    { label: reportText('reconCashFlow'), value: <Amount value={r.cashFlowCents} /> },
    ...steps
      .filter(([, cents]) => cents !== 0)
      .map(([label, cents]) => ({ label: reportText(label), value: <Amount value={cents} /> })),
    {
      label: reportText('reconProfit'),
      value: <Amount value={report.totals.profitCents} weight="total" />,
    },
  ];
}

export function EuerPage() {
  const client = useApiClient();
  const { period, setPeriod } = usePeriod();
  const query = useQuery(euerOptions(client, period));
  const [open, setOpen] = useState<OpenLine | null>(null);
  const report = query.data;

  const columns = useMemo<readonly DataTableColumn<EuerLineResult>[]>(
    () => [
      {
        key: 'line',
        header: reportText('colLine'),
        cell: (row) => row.lineNo,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'code',
        header: reportText('colCode'),
        cell: (row) => row.kennzahl ?? '–',
        nowrap: true,
        stack: false,
      },
      {
        key: 'label',
        header: reportText('colLabel'),
        cell: (row) => (
          <>
            <span className={row.kind === 'sum' ? 'font-semibold' : undefined}>{row.label}</span>
            {row.nonDeductibleCents !== 0 ? (
              <DataTableSub>
                {reportText('nonDeductible', { amount: formatMoney(row.nonDeductibleCents) })}
              </DataTableSub>
            ) : null}
          </>
        ),
        wrap: 'hyphenate',
        stack: 'lead',
      },
      {
        key: 'bookings',
        header: reportText('colBookings'),
        cell: (row) => (row.kind === 'sum' ? '' : row.bookingCount),
        align: 'end',
        nowrap: true,
        stack: false,
      },
      {
        key: 'amount',
        header: reportText('colAmount'),
        cell: (row) =>
          row.positionKey === EUER_POSITIONS.profit ? (
            <ProfitAmount cents={row.valueCents} />
          ) : (
            <Amount value={row.valueCents} weight={row.kind === 'sum' ? 'total' : 'semibold'} />
          ),
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [],
  );

  const title = reportText('euerTitleYear', { year: period.year });
  const filters = <PeriodControls period={period} onChange={setPeriod} />;
  const header = (
    <PageHeader
      title={title}
      subtitle={
        report
          ? reportText('periodRange', {
              from: formatDate(report.period.from),
              to: formatDate(report.period.to),
            })
          : undefined
      }
      aside={
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" size="sm" asChild>
            <a href={euerPdfPath(client, period)} download>
              <FileText aria-hidden /> {reportText('downloadPdf')}
            </a>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <a href={euerCsvPath(client, period)} download>
              <Download aria-hidden /> {reportText('downloadCsv')}
            </a>
          </Button>
          <Button variant="secondary" size="sm" asChild>
            <Link to="/reports/elster" search={{ year: period.year }}>
              {reportText('toElster')}
            </Link>
          </Button>
        </div>
      }
      note={
        report ? (
          <PageHeaderStats
            items={[
              { label: reportText('income'), value: formatMoney(report.totals.incomeCents) },
              { label: reportText('expense'), value: formatMoney(report.totals.expenseCents) },
              {
                label: report.totals.profitCents < 0 ? reportText('loss') : reportText('profit'),
                value: formatMoney(report.totals.profitCents),
              },
            ]}
          />
        ) : undefined
      }
    />
  );

  if (query.isError) {
    return (
      <ListPage
        header={header}
        filters={filters}
        table={
          <EmptyState
            kind="error"
            title={reportText('errorTitle')}
            description={
              isApiError(query.error) && query.error.isNetworkError
                ? undefined
                : reportText('errorText')
            }
            actions={
              <Button
                variant="secondary"
                onClick={() => {
                  void query.refetch();
                }}
              >
                {reportText('retry')}
              </Button>
            }
          />
        }
      />
    );
  }

  const body = report ? (
    <div className="flex flex-col gap-6">
      {report.lock ? (
        <Banner
          tone="locked"
          title={reportText('lockedTitle', { date: formatDate(report.lock.lockedAt.slice(0, 10)) })}
        >
          {reportText('lockedText')}
        </Banner>
      ) : null}
      <SchemaBanner report={report} />
      {report.unassigned.bookingCount > 0 ? (
        <Banner
          tone="critical"
          title={reportText('unassignedTitle', {
            amount: formatMoney(report.unassigned.amountCents),
          })}
          action={
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setOpen({ lineNo: null, label: reportText('entriesUnassigned') });
              }}
            >
              {reportText('unassignedOpen')}
            </Button>
          }
        >
          {reportText('unassignedText', { count: report.unassigned.bookingCount })}
        </Banner>
      ) : null}
      {report.unallocatedTransactions > 0 ? (
        <Banner
          tone="warning"
          title={reportText('unallocatedTitle', { count: report.unallocatedTransactions })}
          action={
            <Button variant="secondary" size="sm" asChild>
              <Link to="/bank">{reportText('toBank')}</Link>
            </Button>
          }
        >
          {reportText('unallocatedText')}
        </Banner>
      ) : null}
      {report.ignoredIncome && report.ignoredIncome.count > 0 ? (
        <Banner
          tone="warning"
          title={reportText('ignoredIncomeTitle', {
            count: report.ignoredIncome.count,
            amount: formatMoney(report.ignoredIncome.sumCents),
          })}
          action={
            <Button variant="secondary" size="sm" asChild>
              <Link to="/allocation?tab=ignored">{reportText('ignoredIncomeOpen')}</Link>
            </Button>
          }
        >
          {reportText('ignoredIncomeText')}
        </Banner>
      ) : null}
      <p className="m-0 text-muted">{reportText('onlyWithValue')}</p>
      {SECTIONS.map(([section, label]) => {
        const lines = report.lines.filter((line) => line.section === section && shown(line));
        return (
          <Card key={section} variant="section" title={reportText(label)}>
            {lines.length === 0 ? (
              <p className="m-0 text-muted">{reportText('nothingInSection')}</p>
            ) : (
              <DataTable
                label={reportText(label)}
                columns={columns}
                data={lines}
                getRowId={getRowId}
                onRowOpen={(row) => {
                  if (row.kind !== 'sum') setOpen({ lineNo: row.lineNo, label: row.label });
                }}
              />
            )}
          </Card>
        );
      })}
      <Card variant="section" title={reportText('reconTitle')}>
        <p className="m-0 text-muted">{reportText('reconText')}</p>
        <KeyValueList aria-label={reportText('reconTitle')} items={reconciliationItems(report)} />
      </Card>
      {report.period.kind === 'year' ? (
        <Card variant="section" title={reportText('turnover')}>
          <Amount value={report.totalTurnoverCents} size="strong" />
          <p className="m-0 text-muted">{reportText('turnoverSub')}</p>
        </Card>
      ) : null}
    </div>
  ) : (
    <DataTable
      label={reportText('euerTitle')}
      columns={columns}
      data={[]}
      getRowId={getRowId}
      state={{ kind: 'loading', what: reportText('loading') }}
    />
  );

  return (
    <>
      <ListPage header={header} filters={filters} table={body} />
      {open ? (
        <EntriesSheet
          period={period}
          line={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      ) : null}
    </>
  );
}
