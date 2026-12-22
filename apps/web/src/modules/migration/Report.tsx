// The report of a dry run or an import: the totals, then the lines that are not created – line
// number and reason, never a cell of the file.
import type { ImportLine, ImportReport } from '@billjack/contracts';
import { useMemo } from 'react';
import { Badge, DataTable, formatMoney, type DataTableColumn } from '../../ui/index.ts';
import { migrationText, reasonText } from './migration.messages.ts';

const OUTCOME = {
  create: { tone: 'positive', key: 'outcomeCreate' },
  duplicate: { tone: 'neutral', key: 'outcomeDuplicate' },
  invalid: { tone: 'critical', key: 'outcomeInvalid' },
} as const;

export function Report({ report }: { report: ImportReport }) {
  const columns = useMemo<DataTableColumn<ImportLine>[]>(
    () => [
      { key: 'line', header: migrationText('colLine'), cell: (row) => row.line, nowrap: true },
      {
        key: 'outcome',
        header: migrationText('colOutcome'),
        cell: (row) => (
          <Badge tone={OUTCOME[row.outcome].tone} variant="plain">
            {migrationText(OUTCOME[row.outcome].key)}
          </Badge>
        ),
        nowrap: true,
      },
      {
        key: 'reason',
        header: migrationText('colReason'),
        cell: (row) => (row.reason === null ? '–' : reasonText(row.reason)),
        wrap: 'anywhere',
      },
    ],
    [],
  );
  const lines = report.lines.filter((line) => line.outcome !== 'create');
  return (
    <section aria-label={migrationText('reportLabel')} className="flex flex-col gap-3">
      <h3 className="text-section m-0">
        {migrationText(report.dryRun ? 'reportTitle' : 'reportDoneTitle')}
      </h3>
      <p className="m-0 text-body">
        {migrationText('reportTotals', {
          rows: report.totals.rows,
          create: report.totals.create,
          duplicate: report.totals.duplicate,
          invalid: report.totals.invalid,
        })}
      </p>
      {report.openSumCents === null ? null : (
        <p className="m-0 text-body">
          {migrationText('reportOpenSum', { amount: formatMoney(report.openSumCents) })}
        </p>
      )}
      {lines.length === 0 ? null : (
        <DataTable
          label={migrationText('reportLabel')}
          columns={columns}
          data={lines}
          getRowId={(row) => String(row.line)}
          density="compact"
          state={{ kind: 'ready' }}
        />
      )}
      {report.truncated ? (
        <p className="m-0 text-meta text-muted">
          {migrationText('reportTruncated', { count: report.lines.length })}
        </p>
      ) : null}
    </section>
  );
}
