// The finished imports of an account (or of all), newest first, each with its original file.
import type { BankImport } from '@billjack/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useMemo } from 'react';
import { useApiClient } from '../../../api/index.ts';
import {
  Button,
  DataTable,
  DataTableLoadMore,
  EmptyState,
  formatDate,
  type DataTableColumn,
} from '../../../ui/index.ts';
import { importFileUrl, importsOptions } from '../api.ts';
import { bankText } from '../bank.messages.ts';

const getRowId = (row: BankImport) => row.id;

export function ImportsTable({
  accountId,
  limit,
  emptyTitle,
  emptyText,
}: {
  accountId: string | null;
  limit: number;
  emptyTitle: string;
  emptyText: string;
}) {
  const client = useApiClient();
  const query = useInfiniteQuery(importsOptions(client, accountId, limit));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  const columns = useMemo<readonly DataTableColumn<BankImport>[]>(
    () => [
      {
        key: 'importedAt',
        header: bankText('colImportedAt'),
        cell: (row) => formatDate(row.importedAt.slice(0, 10)),
        nowrap: true,
        stack: 'lead',
      },
      {
        key: 'period',
        header: bankText('colPeriod'),
        cell: (row) =>
          row.period
            ? bankText('previewPeriod', {
                from: formatDate(row.period.from),
                to: formatDate(row.period.to),
              })
            : '–',
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'file',
        header: bankText('colFile'),
        cell: (row) => row.file.name,
        wrap: 'anywhere',
        stack: 'meta',
      },
      {
        key: 'numbers',
        header: bankText('colNumbers'),
        cell: (row) =>
          row.rowsInvalid > 0
            ? bankText('numbersCellInvalid', {
                new: row.rowsNew,
                duplicate: row.rowsDuplicate,
                invalid: row.rowsInvalid,
              })
            : bankText('numbersCell', { new: row.rowsNew, duplicate: row.rowsDuplicate }),
        nowrap: true,
        stack: 'foot',
      },
      {
        key: 'download',
        header: bankText('colDownload'),
        hideHeader: true,
        cell: (row) => (
          <Button
            variant="link"
            size="sm"
            icon={Download}
            asChild
            aria-label={bankText('downloadLabel', { file: row.file.name })}
          >
            <a href={importFileUrl(row.id)} download>
              {bankText('download')}
            </a>
          </Button>
        ),
        align: 'end',
        nowrap: true,
        stack: false,
      },
    ],
    [],
  );

  if (query.isError && query.data === undefined) {
    return (
      <EmptyState
        kind="error"
        size="inline"
        title={bankText('historyError')}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch();
            }}
          >
            {bankText('retry')}
          </Button>
        }
      />
    );
  }
  if (query.isSuccess && items.length === 0) {
    return <EmptyState size="inline" kind="first-run" title={emptyTitle} description={emptyText} />;
  }
  return (
    <DataTable
      label={bankText('historyTable')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        query.isPending ? { kind: 'loading', what: bankText('historyPlural') } : { kind: 'ready' }
      }
    >
      {query.hasNextPage ? (
        <DataTableLoadMore
          loading={query.isFetchingNextPage}
          onLoadMore={() => {
            void query.fetchNextPage();
          }}
        />
      ) : null}
    </DataTable>
  );
}
