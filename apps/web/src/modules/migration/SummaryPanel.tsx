// The reconciliation after a takeover: count and sums of the old invoices, to compare with the
// old program, and the last runs (kind and counts – no content).
import type { ImportRun, MigrationSummary } from '@billjack/contracts';
import { useMemo } from 'react';
import {
  DataTable,
  FormSection,
  KeyValueList,
  formatDate,
  formatMoney,
  type DataTableColumn,
} from '../../ui/index.ts';
import { migrationText, type MigrationMessageKey } from './migration.messages.ts';

const KIND: Record<ImportRun['kind'], MigrationMessageKey> = {
  contacts: 'runContacts',
  products: 'runProducts',
  legacy_invoice: 'runLegacy',
  number_sequence: 'runNumber',
};

export function SummaryPanel({ summary }: { summary: MigrationSummary }) {
  const columns = useMemo<DataTableColumn<ImportRun>[]>(
    () => [
      {
        key: 'when',
        header: migrationText('colWhen'),
        cell: (run) => formatDate(run.createdAt.slice(0, 10)),
        nowrap: true,
      },
      {
        key: 'kind',
        header: migrationText('colKind'),
        cell: (run) => migrationText(KIND[run.kind]),
      },
      {
        key: 'created',
        header: migrationText('colCreated'),
        cell: (run) => run.createdCount,
        align: 'end',
        nowrap: true,
      },
      {
        key: 'duplicate',
        header: migrationText('colDuplicate'),
        cell: (run) => run.duplicateCount,
        align: 'end',
        nowrap: true,
      },
      {
        key: 'invalid',
        header: migrationText('colInvalid'),
        cell: (run) => run.invalidCount,
        align: 'end',
        nowrap: true,
      },
    ],
    [],
  );
  return (
    <FormSection
      variant="settings"
      title={migrationText('summaryTitle')}
      description={migrationText('summaryDescription')}
    >
      <KeyValueList
        items={[
          { label: migrationText('summaryCount'), value: String(summary.legacy.count) },
          { label: migrationText('summaryGross'), value: formatMoney(summary.legacy.grossCents) },
          { label: migrationText('summaryOpen'), value: formatMoney(summary.legacy.openCents) },
        ]}
      />
      <h3 className="text-section m-0">{migrationText('runsTitle')}</h3>
      <DataTable
        label={migrationText('runsLabel')}
        columns={columns}
        data={summary.runs}
        getRowId={(run) => run.id}
        density="compact"
        state={
          summary.runs.length === 0
            ? { kind: 'empty', title: migrationText('runsEmpty'), description: '' }
            : { kind: 'ready' }
        }
      />
    </FormSection>
  );
}
