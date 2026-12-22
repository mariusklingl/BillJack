// The list of offers: status tabs with counts (expired is derived from the last valid day), search;
// per row status, number and customer, the last valid day and the amount. What the person narrows
// down lives in the address.
import { OFFER_LIST_TABS, type OfferListItem, type OfferListTab } from '@billjack/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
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
  PageHeader,
  PageHeaderAside,
  StatusBadge,
  Tabs,
  formatDate,
  type DataTableColumn,
} from '../../ui/index.ts';
import { offerListOptions, offerSummaryOptions, type ListFilters } from './api.ts';
import { offerText } from './offers.messages.ts';
import { offerBadge } from './status.ts';

const TAB_LABEL = {
  all: 'tabAll',
  draft: 'tabDraft',
  open: 'tabOpen',
  expired: 'tabExpired',
  accepted: 'tabAccepted',
  rejected: 'tabRejected',
  superseded: 'tabSuperseded',
} as const satisfies Record<OfferListTab, string>;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function readFilters(raw: Record<string, unknown>): ListFilters {
  return {
    tab: OFFER_LIST_TABS.find((tab) => tab === raw['tab']) ?? 'all',
    q: text(raw['q']),
  };
}

function writeFilters(filters: ListFilters): Record<string, unknown> {
  return {
    ...(filters.tab !== 'all' ? { tab: filters.tab } : {}),
    ...(filters.q !== '' ? { q: filters.q } : {}),
  };
}

const getRowId = (row: OfferListItem) => row.id;

export function OffersPage() {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const filters = readFilters(useSearch({ strict: false }));
  const [draft, setDraft] = useState<string | null>(null);
  const searchText = draft ?? filters.q;

  const setFilters = (patch: Partial<ListFilters>) => {
    void navigate({ to: '.', search: writeFilters({ ...filters, ...patch }), replace: true });
  };
  const setFiltersRef = useRef(setFilters);
  useEffect(() => {
    setFiltersRef.current = setFilters;
  });
  useEffect(() => {
    if (draft === null) return;
    const timer = window.setTimeout(() => {
      setFiltersRef.current({ q: draft.trim() });
      setDraft(null);
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft]);

  const query = useInfiniteQuery(offerListOptions(client, filters));
  const summary = useQuery(offerSummaryOptions(client, filters.q));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  const columns = useMemo<readonly DataTableColumn<OfferListItem>[]>(
    () => [
      {
        key: 'status',
        header: offerText('colStatus'),
        cell: (row) => {
          const badge = offerBadge(row);
          return <StatusBadge status={badge.status}>{badge.text}</StatusBadge>;
        },
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'number',
        header: offerText('colNumber'),
        cell: (row) => (
          <>
            {row.number ?? offerText('noNumber')}
            {row.version > 1 ? (
              <DataTableSub>{offerText('versionShort', { version: row.version })}</DataTableSub>
            ) : null}
          </>
        ),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'customer',
        header: offerText('colCustomer'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.recipientName ?? offerText('noCustomer')}</DataTableLead>
            <DataTableSub>{row.subject ?? offerText('noSubject')}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'validUntil',
        header: offerText('colValidUntil'),
        cell: (row) => (row.validUntil ? formatDate(row.validUntil) : null),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'gross',
        header: offerText('colAmount'),
        cell: (row) => <Amount value={row.grossCents} />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [],
  );

  const counts = summary.data?.counts;
  const tabItems = OFFER_LIST_TABS.map((tab) => ({
    value: tab,
    label: offerText(TAB_LABEL[tab]),
    count: counts?.[tab] ?? 0,
    ...(tab === 'expired' ? { countTone: 'critical' as const } : {}),
    countLabel: offerText('tabCountLabel', { count: counts?.[tab] ?? 0 }),
  }));

  const createButton = canWrite ? (
    <Button variant="primary" icon={Plus} asChild>
      <Link to="/offers/new">{offerText('create')}</Link>
    </Button>
  ) : undefined;

  const filtering = filters.q !== '' || filters.tab !== 'all';
  const loaded = query.isSuccess;
  const fetchNext = () => {
    void query.fetchNextPage();
  };
  const reset = () => {
    setDraft(null);
    setFilters({ q: '', tab: 'all' });
  };

  const table =
    query.isError && query.data === undefined ? (
      <EmptyState
        kind="error"
        title={offerText('errorTitle')}
        description={
          isApiError(query.error) && query.error.isNetworkError ? undefined : offerText('errorText')
        }
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch();
            }}
          >
            {offerText('retry')}
          </Button>
        }
      />
    ) : loaded && !filtering && items.length === 0 ? (
      <EmptyState
        kind="first-run"
        title={offerText('emptyTitle')}
        description={offerText('emptyText')}
        actions={createButton}
      />
    ) : loaded && items.length === 0 ? (
      <EmptyState
        kind="no-results"
        icon={Search}
        title={
          filters.q !== ''
            ? offerText('noHitsTitle', { query: filters.q })
            : offerText('noHitsFilterText')
        }
        description={filters.q !== '' ? offerText('noHitsText') : undefined}
        actions={
          <Button variant="secondary" onClick={reset}>
            {offerText('resetFilters')}
          </Button>
        }
      />
    ) : (
      <DataTable
        label={offerText('tableLabel')}
        columns={columns}
        data={items}
        getRowId={getRowId}
        state={
          query.isPending
            ? { kind: 'loading', what: offerText('tablePlural') }
            : query.isFetchNextPageError
              ? { kind: 'retry', message: offerText('errorTitle'), onRetry: fetchNext }
              : { kind: 'ready' }
        }
        onRowOpen={(row) => {
          void navigate(
            row.status === 'draft'
              ? { to: '/offers/$offerId/edit', params: { offerId: row.id } }
              : { to: '/offers/$offerId', params: { offerId: row.id } },
          );
        }}
      >
        {query.hasNextPage ? (
          <DataTableLoadMore loading={query.isFetchingNextPage} onLoadMore={fetchNext} />
        ) : null}
      </DataTable>
    );

  return (
    <ListPage
      header={
        <PageHeader
          title={offerText('listTitle')}
          subtitle={offerText('noEuerNote')}
          aside={<PageHeaderAside actions={createButton} />}
        />
      }
      tabs={
        <Tabs
          aria-label={offerText('tabsLabel')}
          items={tabItems}
          value={filters.tab}
          onValueChange={(value) => {
            setFilters({ tab: readFilters({ tab: value }).tab });
          }}
        />
      }
      filters={
        <Input
          size="sm"
          type="search"
          className="w-search-field"
          icon={Search}
          aria-label={offerText('searchLabel')}
          placeholder={offerText('searchPlaceholder')}
          value={searchText}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
      }
      table={table}
    />
  );
}
