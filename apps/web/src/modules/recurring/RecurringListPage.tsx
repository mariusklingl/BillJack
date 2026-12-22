// The list of recurring invoices (REC-01): status tabs with counts, search and customer filter, the
// monthly value of the active templates above; per row status, customer and subject, rhythm, next
// date, stage and amount. What the person narrows down lives in the address.
import {
  RECURRING_LIST_TABS,
  type RecurringListItem,
  type RecurringListTab,
} from '@billjack/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  AutomationMark,
  Badge,
  Button,
  Combobox,
  DataTable,
  DataTableLead,
  DataTableLoadMore,
  DataTableSub,
  EmptyState,
  Input,
  ListPage,
  PageHeader,
  PageHeaderAside,
  PageHeaderStats,
  StatusBadge,
  Tabs,
  formatDate,
  type DataTableColumn,
} from '../../ui/index.ts';
import { templateListOptions, templateSummaryOptions, type ListFilters } from './api.ts';
import { useContactOptions } from './contacts.ts';
import { recurringText } from './recurring.messages.ts';
import { AUTOMATION_MODE, STATUS_BADGE, intervalText } from './words.ts';

const TAB_LABEL = {
  all: 'tabAll',
  active: 'tabActive',
  paused: 'tabPaused',
  due: 'tabDue',
  ended: 'tabEnded',
} as const satisfies Record<RecurringListTab, string>;

const ID = /^[0-9a-f-]{36}$/i;
const ALL_CUSTOMERS = '__all';
const text = (value: unknown): string => (typeof value === 'string' ? value : '');

export function readFilters(raw: Record<string, unknown>): ListFilters {
  const contactId = text(raw['contactId']);
  return {
    tab: RECURRING_LIST_TABS.find((tab) => tab === raw['tab']) ?? 'all',
    q: text(raw['q']),
    contactId: ID.test(contactId) ? contactId : '',
  };
}

function writeFilters(filters: ListFilters): Record<string, unknown> {
  return {
    ...(filters.tab !== 'all' ? { tab: filters.tab } : {}),
    ...(filters.q !== '' ? { q: filters.q } : {}),
    ...(filters.contactId !== '' ? { contactId: filters.contactId } : {}),
  };
}

const getRowId = (row: RecurringListItem) => row.id;

export function RecurringListPage() {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const filters = readFilters(useSearch({ strict: false }));
  const [draft, setDraft] = useState<string | null>(null);
  const searchText = draft ?? filters.q;
  const [customerText, setCustomerText] = useState('');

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

  const query = useInfiniteQuery(templateListOptions(client, filters));
  const summary = useQuery(templateSummaryOptions(client, filters));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const customers = useContactOptions(customerText, filters.contactId);
  const customerOptions = [
    { value: ALL_CUSTOMERS, label: recurringText('customerFilterAll') },
    ...customers.options,
  ];

  const columns = useMemo<readonly DataTableColumn<RecurringListItem>[]>(
    () => [
      {
        key: 'status',
        header: recurringText('colStatus'),
        cell: (row) => {
          const badge = STATUS_BADGE[row.status];
          return (
            <>
              <StatusBadge status={badge.status}>{recurringText(badge.text)}</StatusBadge>
              {row.dueCount > 0 ? (
                <DataTableSub>{recurringText('dueCount', { count: row.dueCount })}</DataTableSub>
              ) : null}
            </>
          );
        },
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'customer',
        header: recurringText('colCustomer'),
        cell: (row) => (
          <>
            <DataTableLead primary>
              {row.recipientName ?? recurringText('noCustomer')}
            </DataTableLead>
            <DataTableSub>{row.subject ?? recurringText('noSubject')}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'interval',
        header: recurringText('colInterval'),
        cell: (row) => intervalText(row.intervalCount, row.intervalUnit),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'next',
        header: recurringText('colNext'),
        cell: (row) => (
          <>
            {row.nextRunDate && row.status === 'active'
              ? formatDate(row.nextRunDate)
              : recurringText('noNextDate')}
            {row.attentionCount > 0 ? (
              <DataTableSub>
                <Badge tone="warning">
                  {recurringText('attentionCount', { count: row.attentionCount })}
                </Badge>
              </DataTableSub>
            ) : null}
          </>
        ),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'automation',
        header: recurringText('colAutomation'),
        cell: (row) => <AutomationMark mode={AUTOMATION_MODE[row.automation]} />,
        nowrap: true,
        stack: 'foot',
      },
      {
        key: 'gross',
        header: recurringText('colAmount'),
        cell: (row) => <Amount value={row.grossCents} />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
    ],
    [],
  );

  const counts = summary.data?.counts;
  const tabItems = RECURRING_LIST_TABS.map((tab) => ({
    value: tab,
    label: recurringText(TAB_LABEL[tab]),
    count: counts?.[tab] ?? 0,
    ...(tab === 'due' ? { countTone: 'critical' as const } : {}),
    countLabel: recurringText('tabCountLabel', { count: counts?.[tab] ?? 0 }),
  }));

  const createButton = canWrite ? (
    <Button variant="primary" icon={Plus} asChild>
      <Link to="/recurring/new">{recurringText('create')}</Link>
    </Button>
  ) : undefined;

  const header = (
    <PageHeader
      title={recurringText('listTitle')}
      subtitle={
        summary.data ? (
          <PageHeaderStats
            items={[
              {
                label: recurringText('sumMonthly'),
                value: <Amount value={summary.data.monthlyCents} />,
              },
              { label: recurringText('sumActive'), value: String(summary.data.counts.active) },
            ]}
          />
        ) : undefined
      }
      aside={<PageHeaderAside actions={createButton} />}
    />
  );

  const filtering = filters.q !== '' || filters.tab !== 'all' || filters.contactId !== '';
  const loaded = query.isSuccess;
  const fetchNext = () => {
    void query.fetchNextPage();
  };
  const reset = () => {
    setDraft(null);
    setFilters({ q: '', tab: 'all', contactId: '' });
  };

  const table =
    query.isError && query.data === undefined ? (
      <EmptyState
        kind="error"
        title={recurringText('errorTitle')}
        description={
          isApiError(query.error) && query.error.isNetworkError
            ? undefined
            : recurringText('errorText')
        }
        actions={
          <Button
            variant="secondary"
            onClick={() => {
              void query.refetch();
            }}
          >
            {recurringText('retry')}
          </Button>
        }
      />
    ) : loaded && !filtering && items.length === 0 ? (
      <EmptyState
        kind="first-run"
        title={recurringText('emptyTitle')}
        description={recurringText('emptyText')}
        actions={createButton}
      />
    ) : loaded && items.length === 0 ? (
      <EmptyState
        kind="no-results"
        icon={Search}
        title={
          filters.q !== ''
            ? recurringText('noHitsTitle', { query: filters.q })
            : recurringText('noHitsFilterText')
        }
        description={filters.q !== '' ? recurringText('noHitsText') : undefined}
        actions={
          <Button variant="secondary" onClick={reset}>
            {recurringText('resetFilters')}
          </Button>
        }
      />
    ) : (
      <DataTable
        label={recurringText('tableLabel')}
        columns={columns}
        data={items}
        getRowId={getRowId}
        state={
          query.isPending
            ? { kind: 'loading', what: recurringText('tablePlural') }
            : query.isFetchNextPageError
              ? { kind: 'retry', message: recurringText('errorTitle'), onRetry: fetchNext }
              : { kind: 'ready' }
        }
        onRowOpen={(row) => {
          void navigate({ to: '/recurring/$templateId', params: { templateId: row.id } });
        }}
      >
        {query.hasNextPage ? (
          <DataTableLoadMore loading={query.isFetchingNextPage} onLoadMore={fetchNext} />
        ) : null}
      </DataTable>
    );

  return (
    <ListPage
      header={header}
      tabs={
        <Tabs
          aria-label={recurringText('tabsLabel')}
          items={tabItems}
          value={filters.tab}
          onValueChange={(value) => {
            setFilters({ tab: readFilters({ tab: value }).tab });
          }}
        />
      }
      filters={
        <>
          <Input
            size="sm"
            type="search"
            className="w-search-field"
            icon={Search}
            aria-label={recurringText('searchLabel')}
            placeholder={recurringText('searchPlaceholder')}
            value={searchText}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <Combobox
            size="sm"
            className="w-search-field"
            aria-label={recurringText('customerFilterLabel')}
            placeholder={recurringText('customerFilterPlaceholder')}
            options={customerOptions}
            value={filters.contactId === '' ? ALL_CUSTOMERS : filters.contactId}
            onSearch={setCustomerText}
            loading={customers.loading}
            onValueChange={(value) => {
              setFilters({ contactId: value === ALL_CUSTOMERS ? '' : value });
            }}
          />
        </>
      }
      table={table}
    />
  );
}
