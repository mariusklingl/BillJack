// SCR-51: the ELSTER help – line, code, label and value as ELSTER takes them (comma, no
// thousands separator, no €), to copy and tick off one by one; the control sums 23/75/97 at the
// end. Nothing is transmitted (RPT-05). Ticks live in the page only.
import type { ElsterRow, EuerReport } from '@billjack/contracts';
import { EUER_POSITIONS } from '@billjack/domain';
import { useQuery } from '@tanstack/react-query';
import { Copy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { isApiError, useApiClient } from '../../api/index.ts';
import {
  Button,
  Card,
  Checkbox,
  DataTable,
  EmptyState,
  KeyValueList,
  ListPage,
  PageHeader,
  type DataTableColumn,
} from '../../ui/index.ts';
import { euerCsvPath, euerOptions } from './api.ts';
import { SchemaBanner } from './EuerPage.tsx';
import { usePeriod, YearSelect } from './period.tsx';
import { reportText } from './reports.messages.ts';

/** Cents as ELSTER takes them: `1234,56`, `-12,00`. */
export function elsterAmount(cents: number): string {
  const absolute = Math.abs(cents);
  const value = `${String(Math.trunc(absolute / 100))},${String(absolute % 100).padStart(2, '0')}`;
  return cents < 0 ? `-${value}` : value;
}

const SECTION = {
  income: 'sectionIncomeShort',
  expense: 'sectionExpenseShort',
  private: 'sectionPrivateShort',
} as const satisfies Record<ElsterRow['section'], string>;

const INCOME_TYPE = {
  freelance: 'incomeTypeFreelance',
  trade: 'incomeTypeTrade',
} as const;

const rowId = (row: ElsterRow) => `${row.section}-${String(row.lineNo)}-${row.kennzahl ?? ''}`;

/** The control sums (income, expense, profit) as `label`/`value` pairs, by their line. */
export function controlSums(report: EuerReport, format: (cents: number) => string) {
  return [EUER_POSITIONS.sumIncome, EUER_POSITIONS.sumExpense, EUER_POSITIONS.profit].flatMap(
    (key) => {
      const line = report.lines.find((candidate) => candidate.positionKey === key);
      return line
        ? [
            {
              label: reportText('figureLine', { line: line.lineNo, label: line.label }),
              value: format(line.valueCents),
            },
          ]
        : [];
    },
  );
}

export function ElsterPage() {
  const client = useApiClient();
  const { period, setPeriod } = usePeriod(false);
  const query = useQuery(euerOptions(client, { year: period.year }));
  const [done, setDone] = useState<ReadonlySet<string>>(new Set());
  const [copied, setCopied] = useState<string | null>(null);
  const report = query.data;
  const rows = useMemo(() => report?.elster ?? [], [report]);

  const columns = useMemo<readonly DataTableColumn<ElsterRow>[]>(
    () => [
      {
        key: 'done',
        header: reportText('checkDone'),
        hideHeader: true,
        cell: (row) => (
          <Checkbox
            aria-label={reportText('elsterDone', { line: row.lineNo })}
            checked={done.has(rowId(row))}
            onCheckedChange={(checked) => {
              setDone((current) => {
                const next = new Set(current);
                if (checked) next.add(rowId(row));
                else next.delete(rowId(row));
                return next;
              });
            }}
          />
        ),
        stack: false,
      },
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
        cell: (row) => row.label,
        wrap: 'hyphenate',
        stack: 'lead',
      },
      {
        key: 'value',
        header: reportText('colAmount'),
        cell: (row) => <span className="font-semibold">{elsterAmount(row.valueCents)}</span>,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'copy',
        header: reportText('copyColumn'),
        hideHeader: true,
        cell: (row) => (
          <Button
            variant="quiet"
            size="sm"
            aria-label={reportText('elsterCopy', { line: row.lineNo })}
            onClick={() => {
              void navigator.clipboard
                .writeText(elsterAmount(row.valueCents))
                .then(() => {
                  setCopied(rowId(row));
                })
                .catch(() => {
                  setCopied(null);
                });
            }}
          >
            <Copy aria-hidden />
            {copied === rowId(row) ? reportText('elsterCopied') : null}
          </Button>
        ),
        stack: false,
      },
    ],
    [done, copied],
  );

  const filters = (
    <YearSelect
      value={period.year}
      onChange={(year) => {
        setDone(new Set());
        setPeriod({ year });
      }}
    />
  );
  const header = (
    <PageHeader
      title={reportText('elsterTitleYear', { year: period.year })}
      aside={
        <Button variant="secondary" size="sm" asChild>
          <a href={euerCsvPath(client, { year: period.year })} download>
            {reportText('downloadCsv')}
          </a>
        </Button>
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

  const incomeType = report?.incomeType ?? null;
  const body = report ? (
    <div className="flex flex-col gap-6">
      <SchemaBanner report={report} />
      <div className="flex flex-col gap-1">
        <p className="m-0 font-semibold">{reportText('elsterLead', { year: report.taxYear })}</p>
        <p className="m-0 text-muted">{reportText('elsterHint')}</p>
      </div>
      <Card variant="section" title={reportText('elsterHead')}>
        <KeyValueList
          items={[
            {
              label: reportText('elsterIncomeType'),
              value:
                incomeType === null
                  ? reportText('incomeTypeUnknown')
                  : reportText(INCOME_TYPE[incomeType]),
            },
          ]}
        />
      </Card>
      {rows.length === 0 ? (
        <p className="m-0 text-muted">{reportText('elsterEmpty')}</p>
      ) : (
        <Card
          variant="section"
          title={reportText('elsterRows')}
          meta={reportText('elsterProgress', { done: done.size, total: rows.length })}
        >
          <DataTable
            label={reportText('elsterRows')}
            columns={columns}
            data={rows}
            getRowId={rowId}
            groups={{
              key: (row) => row.section,
              label: (key) =>
                reportText(SECTION[key === 'income' || key === 'expense' ? key : 'private']),
            }}
          />
        </Card>
      )}
      <Card variant="section" title={reportText('elsterControl')}>
        <p className="m-0 text-muted">{reportText('elsterControlText')}</p>
        <KeyValueList items={controlSums(report, elsterAmount)} />
      </Card>
    </div>
  ) : (
    <DataTable
      label={reportText('elsterRows')}
      columns={columns}
      data={[]}
      getRowId={rowId}
      state={{ kind: 'loading', what: reportText('loading') }}
    />
  );

  return <ListPage header={header} filters={filters} table={body} />;
}
