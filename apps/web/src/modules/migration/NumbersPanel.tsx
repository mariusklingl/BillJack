// Start values of the number ranges (MIG-05, R-NUM-05): per range the next number and, as long
// as BillJack has not handed out a number of it, a field to raise it. Afterwards it is fixed.
import type { MigrationSequenceType, StartNumberState } from '@billjack/contracts';
import { useMemo, useState } from 'react';
import { isApiError } from '../../api/index.ts';
import {
  Badge,
  Button,
  DataTable,
  FormSection,
  Input,
  toast,
  type DataTableColumn,
} from '../../ui/index.ts';
import { useSetStartNumber } from './api.ts';
import { migrationText, type MigrationMessageKey } from './migration.messages.ts';

const RANGE: Record<MigrationSequenceType, MigrationMessageKey> = {
  invoice: 'rangeInvoice',
  correction: 'rangeCorrection',
  contact: 'rangeContact',
  product: 'rangeProduct',
};

const MAX_START = 999_999_999;

function StartField({ state }: { state: StartNumberState }) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const save = useSetStartNumber();
  const submit = () => {
    const value = /^\d{1,9}$/.test(text.trim()) ? Number(text.trim()) : Number.NaN;
    if (!(value >= 1 && value <= MAX_START)) {
      setError(migrationText('startInvalid'));
      return;
    }
    setError(null);
    save.mutate(
      { type: state.type as MigrationSequenceType, nextValue: value },
      {
        onSuccess: () => {
          setText('');
          toast({ tone: 'positive', title: migrationText('startSaved') });
        },
        onError: (failure) => {
          if (isApiError(failure) && failure.code === 'MIGRATION_SEQUENCE_IN_USE') {
            toast({
              tone: 'critical',
              title: migrationText('startInUse'),
              description: migrationText('startInUseText'),
            });
          } else if (isApiError(failure) && failure.code === 'RULE_VIOLATION') {
            toast({
              tone: 'critical',
              title: migrationText('startLower'),
              description: migrationText('startLowerText'),
            });
          } else {
            toast({
              tone: 'critical',
              title: migrationText('startFailed'),
              description: migrationText('startFailedText'),
            });
          }
        },
      },
    );
  };
  return (
    <div className="flex flex-wrap items-start gap-2">
      <div className="flex flex-col gap-1">
        <Input
          aria-label={`${migrationText('colNewStart')} – ${migrationText(RANGE[state.type as MigrationSequenceType])}`}
          inputMode="numeric"
          value={text}
          invalid={error !== null}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') submit();
          }}
        />
        {error === null ? null : <span className="text-meta text-status-critical">{error}</span>}
      </div>
      <Button variant="secondary" size="sm" loading={save.isPending} onClick={submit}>
        {migrationText('setStart')}
      </Button>
    </div>
  );
}

export function NumbersPanel({ sequences }: { sequences: readonly StartNumberState[] }) {
  const columns = useMemo<DataTableColumn<StartNumberState>[]>(
    () => [
      {
        key: 'range',
        header: migrationText('colRange'),
        cell: (row) => (
          <span className="font-semibold">
            {migrationText(RANGE[row.type as MigrationSequenceType])}
          </span>
        ),
        nowrap: true,
      },
      {
        key: 'format',
        header: migrationText('colFormat'),
        cell: (row) => row.format,
        nowrap: true,
      },
      {
        key: 'next',
        header: migrationText('colNext'),
        cell: (row) => row.nextValue,
        align: 'end',
        nowrap: true,
      },
      {
        key: 'start',
        header: migrationText('colNewStart'),
        cell: (row) =>
          row.settable ? (
            <StartField state={row} />
          ) : (
            <Badge tone="muted" variant="plain">
              {migrationText('fixed')}
            </Badge>
          ),
      },
    ],
    [],
  );
  return (
    <FormSection
      variant="settings"
      title={migrationText('numbersTitle')}
      description={migrationText('numbersDescription')}
    >
      <DataTable
        label={migrationText('numbersLabel')}
        columns={columns}
        data={sequences}
        getRowId={(row) => row.type}
        density="compact"
        state={{ kind: 'ready' }}
      />
    </FormSection>
  );
}
