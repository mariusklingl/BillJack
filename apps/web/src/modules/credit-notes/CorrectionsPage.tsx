// SCR-29: the list of corrections – cancellations and partial corrections – with status tabs
// (drafts, refund still owed, settled) and search. Tab and search live in the address.
import {
  CORRECTION_LIST_TABS,
  type CorrectionListItem,
  type CorrectionListTab,
} from '@billjack/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient } from '../../api/index.ts';
import {
  Amount,
  Button,
  DataTable,
  DataTableLead,
  DataTableLoadMore,
  DataTableSub,
  EmptyState,
  Input,
  ListPage,
  LockMark,
  PageHeader,
  StatusBadge,
  Tabs,
  formatDate,
  type DataTableColumn,
} from '../../ui/index.ts';
import { correctionListOptions } from './api.ts';
import { correctionText } from './corrections.messages.ts';
import { correctionBadge } from './status.ts';

const TAB_LABEL = {
  all: 'tabAll',
  draft: 'tabDraft',
  refund_due: 'tabRefundDue',
  settled: 'tabSettled',
} as const satisfies Record<CorrectionListTab, string>;

const getRowId = (row: CorrectionListItem) => row.id;

function readSearch(raw: Record<string, unknown>): { tab: CorrectionListTab; q: string } {
  return {
    tab: CORRECTION_LIST_TABS.find((tab) => tab === raw['tab']) ?? 'all',
    q: typeof raw['q'] === 'string' ? raw['q'] : '',
  };
}

export function CorrectionsPage() {
  const client = useApiClient();
  const navigate = useNavigate();
  const search = readSearch(useSearch({ strict: false }));
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? search.q;

  const setSearch = (patch: Partial<{ tab: CorrectionListTab; q: string }>) => {
    const next = { ...search, ...patch };
    void navigate({
      to: '.',
      search: {
        ...(next.tab === 'all' ? {} : { tab: next.tab }),
        ...(next.q === '' ? {} : { q: next.q }),
      },
      replace: true,
    });
  };
  const setSearchRef = useRef(setSearch);
  useEffect(() => {
    setSearchRef.current = setSearch;
  });
  useEffect(() => {
    if (draft === null) return;
    const timer = window.setTimeout(() => {
      setSearchRef.current({ q: draft.trim() });
      setDraft(null);
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft]);

  const query = useInfiniteQuery(correctionListOptions(client, search));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  const columns = useMemo<readonly DataTableColumn<CorrectionListItem>[]>(
    () => [
      {
        key: 'status',
        header: correctionText('colStatus'),
        cell: (row) => {
          const badge = correctionBadge(row.status);
          return <StatusBadge status={badge.status}>{badge.label}</StatusBadge>;
        },
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'number',
        header: correctionText('colNumber'),
        cell: (row) => (
          <>
            {row.finalizedAt ? (
              <DataTableLead primary>
                <LockMark label={correctionText('lockedLabel')} /> {row.number}
              </DataTableLead>
            ) : (
              <DataTableLead>{correctionText('draftNumber')}</DataTableLead>
            )}
            <DataTableSub>
              {correctionText(
                row.correctionKind === 'cancellation' ? 'kindCancellation' : 'kindPartial',
              )}
            </DataTableSub>
          </>
        ),
        nowrap: true,
        stack: 'lead',
      },
      {
        key: 'invoice',
        header: correctionText('colInvoice'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.invoiceNumber}</DataTableLead>
            <DataTableSub>{row.recipientName ?? correctionText('noCustomer')}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'foot',
      },
      {
        key: 'date',
        header: correctionText('colDate'),
        cell: (row) => (row.invoiceDate ? formatDate(row.invoiceDate) : '–'),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'gross',
        header: correctionText('colAmount'),
        cell: (row) => <Amount value={row.grossCents} />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'refund',
        header: correctionText('colRefund'),
        cell: (row) => (row.finalizedAt ? <Amount value={row.refundDueCents} /> : '–'),
        align: 'end',
        nowrap: true,
        stack: false,
      },
    ],
    [],
  );

  const filtering = search.q !== '' || search.tab !== 'all';
  const fetchNext = () => {
    void query.fetchNextPage();
  };
  const table =
    query.isError && query.data === undefined ? (
      <EmptyState
        kind="error"
        title={correctionText('errorTitle')}
        description={
          isApiError(query.error) && query.error.isNetworkError
            ? undefined
            : correctionText('errorText')
        }
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch();
            }}
          >
            {correctionText('retry')}
          </Button>
        }
      />
    ) : query.isSuccess && items.length === 0 && !filtering ? (
      <EmptyState
        kind="first-run"
        title={correctionText('emptyTitle')}
        description={correctionText('emptyText')}
        actions={
          <Button variant="secondary" asChild>
            <Link to="/invoices">{correctionText('toInvoices')}</Link>
          </Button>
        }
      />
    ) : query.isSuccess && items.length === 0 ? (
      <EmptyState
        kind="no-results"
        icon={Search}
        title={
          search.q !== ''
            ? correctionText('noHitsTitle', { query: search.q })
            : correctionText('noHitsFilter')
        }
        {...(search.q !== '' ? { description: correctionText('noHitsText') } : {})}
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(null);
              setSearch({ tab: 'all', q: '' });
            }}
          >
            {correctionText('resetFilters')}
          </Button>
        }
      />
    ) : (
      <DataTable
        label={correctionText('tableLabel')}
        columns={columns}
        data={items}
        getRowId={getRowId}
        state={
          query.isPending
            ? { kind: 'loading', what: correctionText('tablePlural') }
            : query.isFetchNextPageError
              ? { kind: 'retry', message: correctionText('errorTitle'), onRetry: fetchNext }
              : { kind: 'ready' }
        }
        onRowOpen={(row) => {
          void navigate({ to: '/corrections/$correctionId', params: { correctionId: row.id } });
        }}
      >
        {query.hasNextPage ? (
          <DataTableLoadMore loading={query.isFetchingNextPage} onLoadMore={fetchNext} />
        ) : null}
      </DataTable>
    );

  return (
    <ListPage
      header={<PageHeader title={correctionText('listTitle')} />}
      tabs={
        <Tabs
          aria-label={correctionText('tabsLabel')}
          items={CORRECTION_LIST_TABS.map((tab) => ({
            value: tab,
            label: correctionText(TAB_LABEL[tab]),
          }))}
          value={search.tab}
          onValueChange={(value) => {
            setSearch({ tab: readSearch({ tab: value }).tab });
          }}
        />
      }
      filters={
        <Input
          size="sm"
          type="search"
          className="w-search-field"
          icon={Search}
          aria-label={correctionText('searchLabel')}
          placeholder={correctionText('searchPlaceholder')}
          value={text}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      }
      table={table}
    />
  );
}
