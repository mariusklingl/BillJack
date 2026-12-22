// ALC-09: what still has no counterpart – bank lines without a document and receipts without a
// payment, for one period. Each row leads on: to the workbench or to the receipt.
import type { ReceiptListItem, Transaction } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useMemo } from 'react';
import { useApiClient } from '../../api/index.ts';
import {
  Amount,
  Button,
  DataTable,
  DataTableLead,
  DataTableSub,
  DateInput,
  EmptyState,
  formatDate,
  ListPage,
  PageHeader,
  Tabs,
  type DataTableColumn,
} from '../../ui/index.ts';
import { allocationText } from './allocation.messages.ts';
import { unallocatedOptions, unpaidReceiptsOptions } from './api.ts';
import { readPeriodSearch, writePeriodSearch, type PeriodSearch } from './search-params.ts';

const lineId = (row: Transaction) => row.id;
const receiptId = (row: ReceiptListItem) => row.id;

export function WorklistsPage() {
  const client = useApiClient();
  const navigate = useNavigate();
  const search = readPeriodSearch(useSearch({ strict: false }));
  const period = { from: search.from, to: search.to };
  const lines = useQuery(unallocatedOptions(client, period));
  const receipts = useQuery(unpaidReceiptsOptions(client, period));

  const setSearch = (patch: Partial<PeriodSearch>) => {
    void navigate({
      to: '/allocation/lists',
      search: writePeriodSearch({ ...search, ...patch }),
      replace: true,
    });
  };

  const lineColumns = useMemo<readonly DataTableColumn<Transaction>[]>(
    () => [
      {
        key: 'date',
        header: allocationText('listsColDate'),
        cell: (row) => formatDate(row.bookingDate),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: allocationText('listsColName'),
        cell: (row) => (
          <>
            <DataTableLead primary>
              {row.counterpartyName ?? allocationText('panelNoName')}
            </DataTableLead>
            {row.reference ? <DataTableSub>{row.reference}</DataTableSub> : null}
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'amount',
        header: allocationText('listsColAmount'),
        cell: (row) => <Amount value={row.amountCents} sign="always" />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'open',
        header: allocationText('listsColOpen'),
        cell: (row) => <Amount value={row.openCents} sign="none" weight="regular" />,
        align: 'end',
        nowrap: true,
        stack: false,
      },
    ],
    [],
  );

  const receiptColumns = useMemo<readonly DataTableColumn<ReceiptListItem>[]>(
    () => [
      {
        key: 'number',
        header: allocationText('listsColNumber'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.number ?? allocationText('candNoNumber')}</DataTableLead>
            <DataTableSub>{row.counterpartyName ?? ''}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'due',
        header: allocationText('listsColDue'),
        cell: (row) => (row.dueDate ? formatDate(row.dueDate) : '–'),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'open',
        header: allocationText('listsColOpen'),
        cell: (row) => <Amount value={row.openCents} sign="none" />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [],
  );

  const onReceipts = search.list === 'receipts';
  const filtering = search.from !== null || search.to !== null;
  const query = onReceipts ? receipts : lines;

  const table = query.isError ? (
    <EmptyState
      kind="error"
      title={allocationText('listsLoadError')}
      description={allocationText('loadErrorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch();
          }}
        >
          {allocationText('retry')}
        </Button>
      }
    />
  ) : query.isSuccess && (query.data?.items.length ?? 0) === 0 ? (
    filtering ? (
      <EmptyState
        kind="no-results"
        icon={Search}
        title={allocationText('emptyNoHitsTitle')}
        description={allocationText('emptyNoHitsText')}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              setSearch({ from: null, to: null });
            }}
          >
            {allocationText('listsNoHitsReset')}
          </Button>
        }
      />
    ) : (
      <EmptyState
        kind="done"
        title={allocationText(
          onReceipts ? 'listsReceiptsEmptyTitle' : 'listsTransactionsEmptyTitle',
        )}
        description={allocationText(
          onReceipts ? 'listsReceiptsEmptyText' : 'listsTransactionsEmptyText',
        )}
      />
    )
  ) : onReceipts ? (
    <DataTable
      label={allocationText('listsReceiptsTable')}
      columns={receiptColumns}
      data={receipts.data?.items ?? []}
      getRowId={receiptId}
      state={
        receipts.isPending
          ? { kind: 'loading', what: allocationText('listsReceiptsTable') }
          : { kind: 'ready' }
      }
      rowActions={{
        visible: 'always',
        render: (row) => (
          <Link
            to="/receipts/$receiptId"
            params={{ receiptId: row.id }}
            className="text-link"
            aria-label={`${allocationText('listsOpenReceipt')}: ${row.number ?? allocationText('candNoNumber')}`}
          >
            {allocationText('listsOpenReceipt')}
          </Link>
        ),
      }}
    />
  ) : (
    <DataTable
      label={allocationText('listsTransactionsTable')}
      columns={lineColumns}
      data={lines.data?.items ?? []}
      getRowId={lineId}
      state={
        lines.isPending
          ? { kind: 'loading', what: allocationText('listsTransactionsTable') }
          : { kind: 'ready' }
      }
      rowActions={{
        visible: 'always',
        render: (row) => (
          <Link
            to="/allocation"
            search={{ tx: row.id }}
            className="text-link"
            aria-label={allocationText('listsAllocateLabel', {
              name: row.counterpartyName ?? allocationText('panelNoName'),
            })}
          >
            {allocationText('listsAllocate')}
          </Link>
        ),
      }}
    />
  );

  return (
    <ListPage
      header={
        <PageHeader title={allocationText('listsTitle')} subtitle={allocationText('listsLead')} />
      }
      tabs={
        <Tabs
          aria-label={allocationText('listsTabs')}
          value={search.list}
          onValueChange={(value) => {
            setSearch({ list: value === 'receipts' ? 'receipts' : 'transactions' });
          }}
          items={[
            {
              value: 'transactions',
              label: allocationText('listsTabTransactions'),
              count: lines.data?.items.length,
            },
            {
              value: 'receipts',
              label: allocationText('listsTabReceipts'),
              count: receipts.data?.items.length,
            },
          ]}
        />
      }
      filters={
        <DateInput
          mode="range"
          aria-label={allocationText('listsPeriod')}
          className="w-date-range"
          value={{ from: search.from, to: search.to }}
          onValueChange={(value) => {
            setSearch({ from: value.from, to: value.to });
          }}
        />
      }
      table={table}
    />
  );
}
