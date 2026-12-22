// PLT-06: the history of the workspace – who changed what and when, from the audit log. Entries
// are never changed or removed; a correction is a new entry. Filter by kind and period. Owners
// can have the hash chain of the log recomputed: the answer says whether an entry was changed
// or removed afterwards.
import type { AuditEntry } from '@billjack/contracts';
import { useInfiniteQuery, useMutation } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Banner,
  Button,
  DataTable,
  DateInput,
  EmptyState,
  ListPage,
  PageHeader,
  PageHeaderAside,
  PageHeaderNote,
  Select,
  formatDate,
  type DataTableColumn,
} from '../../ui/index.ts';
import { historyOptions, verifyAuditChain } from './api.ts';
import { dashboardText } from './dashboard.messages.ts';

const ALL = 'all';

const ENTITY_TYPES = [
  ['invoice', () => dashboardText('historyEntityInvoice')],
  ['receipt', () => dashboardText('historyEntityReceipt')],
  ['transaction', () => dashboardText('historyEntityTransaction')],
  ['contact', () => dashboardText('historyEntityContact')],
  ['product', () => dashboardText('historyEntityProduct')],
  ['company_profile', () => dashboardText('historyEntityCompany')],
] as const;

const entityLabel = (type: string): string =>
  ENTITY_TYPES.find(([key]) => key === type)?.[1]() ?? type;

const actorLabel = (entry: AuditEntry): string => {
  switch (entry.actor.kind) {
    case 'user':
      return entry.actor.name;
    case 'api_token':
      return `${entry.actor.name} · ${dashboardText('historyActorToken')}`;
    case 'job':
      return dashboardText('historyActorJob');
  }
};

const getRowId = (row: AuditEntry) => row.id;

export function HistoryPage() {
  const client = useApiClient();
  const [entityType, setEntityType] = useState(ALL);
  const [range, setRange] = useState<{ from: string | null; to: string | null }>({
    from: null,
    to: null,
  });
  const filters = {
    entityType: entityType === ALL ? undefined : entityType,
    from: range.from ?? undefined,
    to: range.to ?? undefined,
  };
  const query = useInfiniteQuery(historyOptions(client, filters));
  const canVerify = useCan('manage');
  const verification = useMutation({ mutationFn: () => verifyAuditChain(client) });
  const rows = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const filtered = entityType !== ALL || range.from !== null || range.to !== null;

  const columns = useMemo<readonly DataTableColumn<AuditEntry>[]>(
    () => [
      {
        key: 'when',
        header: dashboardText('historyColWhen'),
        cell: (row) => `${formatDate(row.occurredAt.slice(0, 10))} ${row.occurredAt.slice(11, 16)}`,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'what',
        header: dashboardText('historyColWhat'),
        cell: (row) => row.summary,
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'kind',
        header: dashboardText('historyColKind'),
        cell: (row) => entityLabel(row.entity.type),
        nowrap: true,
        stack: false,
      },
      {
        key: 'who',
        header: dashboardText('historyColWho'),
        cell: (row) => actorLabel(row),
        wrap: 'anywhere',
        stack: 'foot',
      },
    ],
    [],
  );

  const filterRow = (
    <div className="flex flex-wrap items-end gap-3">
      <Select
        size="sm"
        aria-label={dashboardText('historyFilterType')}
        options={[
          { value: ALL, label: dashboardText('historyFilterTypeAll') },
          ...ENTITY_TYPES.map(([value, label]) => ({ value, label: label() })),
        ]}
        value={entityType}
        onValueChange={setEntityType}
      />
      <DateInput
        mode="range"
        size="sm"
        aria-label={dashboardText('historyFilterRange')}
        className="w-date-range"
        value={range}
        onValueChange={setRange}
      />
    </div>
  );

  const header = (
    <PageHeader
      title={dashboardText('historyTitle')}
      subtitle={dashboardText('historySubtitle')}
      aside={
        canVerify ? (
          <PageHeaderAside
            actions={
              <Button
                variant="secondary"
                loading={verification.isPending}
                onClick={() => {
                  verification.mutate();
                }}
              >
                {dashboardText('historyVerify')}
              </Button>
            }
            note={<PageHeaderNote>{dashboardText('historyVerifyNote')}</PageHeaderNote>}
          />
        ) : undefined
      }
    />
  );

  const verdict = verification.isError ? (
    <Banner tone="warning" title={dashboardText('historyVerifyFailed')} />
  ) : verification.data === undefined ? null : verification.data.ok ? (
    <Banner
      tone="info"
      title={dashboardText('historyVerifyOk', { count: verification.data.entries })}
      onDismiss={() => {
        verification.reset();
      }}
    />
  ) : (
    <Banner tone="critical" title={dashboardText('historyVerifyBroken')}>
      {dashboardText('historyVerifyBrokenBody', { seq: verification.data.brokenAtSeq ?? 0 })}
    </Banner>
  );

  const content = query.isError ? (
    <EmptyState
      kind="error"
      title={dashboardText('historyErrorTitle')}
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
  ) : !query.isPending && rows.length === 0 ? (
    <EmptyState
      kind={filtered ? 'no-results' : 'first-run'}
      title={filtered ? dashboardText('historyEmptyFiltered') : dashboardText('historyEmptyTitle')}
    />
  ) : (
    <div className="flex flex-col gap-4">
      <DataTable
        label={dashboardText('historyTitle')}
        columns={columns}
        data={rows}
        getRowId={getRowId}
        state={
          query.isPending ? { kind: 'loading', what: dashboardText('historyWhat') } : undefined
        }
      />
      {query.hasNextPage ? (
        <div>
          <Button
            variant="secondary"
            loading={query.isFetchingNextPage}
            onClick={() => {
              void query.fetchNextPage();
            }}
          >
            {dashboardText('historyMore')}
          </Button>
        </div>
      ) : null}
    </div>
  );

  const table =
    verdict === null ? (
      content
    ) : (
      <div className="flex flex-col gap-4">
        {verdict}
        {content}
      </div>
    );

  return <ListPage header={header} filters={filterRow} table={table} />;
}
