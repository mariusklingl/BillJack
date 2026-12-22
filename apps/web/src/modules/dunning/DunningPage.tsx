// Mahnwesen: the overdue invoices with the level that is due now (a suggestion, nothing is
// written or sent by itself). From a row the person creates the letter and then sends it.
import type { DunningCandidate } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { Settings } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Button,
  DataTable,
  DataTableLead,
  DataTableSub,
  EmptyState,
  ListPage,
  PageHeader,
  PageHeaderAside,
  SegmentedControl,
  formatDate,
  type DataTableColumn,
} from '../../ui/index.ts';
import { candidatesOptions, dunningSettingsOptions } from './api.ts';
import { dunningText } from './dunning.messages.ts';
import { DunningFlow, useDunningFlow } from './DunningFlow.tsx';

const getRowId = (row: DunningCandidate) => row.invoiceId;

export function DunningPage() {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const [scope, setScope] = useState<'due' | 'all'>('due');
  const query = useQuery(candidatesOptions(client, scope));
  const settings = useQuery(dunningSettingsOptions(client));
  const flow = useDunningFlow();
  const levelName = useMemo(() => {
    const names = new Map((settings.data?.levels ?? []).map((level) => [level.level, level.name]));
    return (level: number | null) => (level === null ? null : (names.get(level) ?? null));
  }, [settings.data]);

  const columns = useMemo<readonly DataTableColumn<DunningCandidate>[]>(
    () => [
      {
        key: 'number',
        header: dunningText('colNumber'),
        cell: (row) => row.number,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'customer',
        header: dunningText('colCustomer'),
        cell: (row) => <DataTableLead primary>{row.recipientName ?? ''}</DataTableLead>,
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'due',
        header: dunningText('colDue'),
        cell: (row) => (
          <>
            {formatDate(row.dueDate)}
            <DataTableSub>{dunningText('overdueDays', { count: row.daysOverdue })}</DataTableSub>
          </>
        ),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'last',
        header: dunningText('colLast'),
        cell: (row) =>
          row.lastLevel === null ? (
            dunningText('noLetterYet')
          ) : (
            <>
              {levelName(row.lastLevel) ?? String(row.lastLevel)}
              {row.lastNoticeDate ? (
                <DataTableSub>{formatDate(row.lastNoticeDate)}</DataTableSub>
              ) : null}
            </>
          ),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'suggested',
        header: dunningText('colSuggested'),
        cell: (row) =>
          levelName(row.suggestedLevel) ??
          (row.deadlineRunsUntil === null
            ? dunningText('nothingDue')
            : dunningText('deadlineRuns', { date: formatDate(row.deadlineRunsUntil) })),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'open',
        header: dunningText('colOpen'),
        cell: (row) => <Amount value={row.openCents} />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [levelName],
  );

  const items = query.data?.items ?? [];
  const table = query.isError ? (
    <EmptyState
      kind="error"
      title={dunningText('errorTitle')}
      description={dunningText('errorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch();
          }}
        >
          {dunningText('retry')}
        </Button>
      }
    />
  ) : query.isSuccess && items.length === 0 ? (
    <EmptyState
      kind="no-results"
      title={dunningText('emptyTitle')}
      description={dunningText('emptyText')}
    />
  ) : (
    <DataTable
      label={dunningText('tableLabel')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        query.isPending ? { kind: 'loading', what: dunningText('tablePlural') } : { kind: 'ready' }
      }
      onRowOpen={(row) => {
        void navigate({ to: '/invoices/$invoiceId', params: { invoiceId: row.invoiceId } });
      }}
      {...(canWrite
        ? {
            rowActions: {
              visible: 'always' as const,
              render: (row: DunningCandidate) => (
                <Button
                  variant="secondary"
                  size="sm"
                  aria-label={`${dunningText('createFor')}: ${row.number}`}
                  onClick={() => {
                    flow.create({
                      invoiceId: row.invoiceId,
                      number: row.number,
                      openCents: row.openCents,
                      contactId: row.contactId,
                      level: row.suggestedLevel,
                    });
                  }}
                >
                  {dunningText('createFor')}
                </Button>
              ),
            },
          }
        : {})}
    />
  );

  return (
    <>
      <ListPage
        header={
          <PageHeader
            title={dunningText('pageTitle')}
            subtitle={dunningText('pageLead')}
            aside={
              <PageHeaderAside
                actions={
                  <Button variant="secondary" icon={Settings} asChild>
                    <Link to="/settings/dunning">{dunningText('settingsLink')}</Link>
                  </Button>
                }
              />
            }
          />
        }
        filters={
          <SegmentedControl
            aria-label={dunningText('scopeLabel')}
            value={scope}
            onValueChange={(value) => {
              setScope(value === 'all' ? 'all' : 'due');
            }}
            items={[
              { value: 'due', label: dunningText('scopeDue') },
              { value: 'all', label: dunningText('scopeAll') },
            ]}
          />
        }
        table={table}
      />
      <DunningFlow flow={flow} />
    </>
  );
}
