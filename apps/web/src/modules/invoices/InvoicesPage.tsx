// The list of invoices (SCR-20): status tabs with counts, search, period and customer filter,
// sortable columns, sums above, "Mehr laden". Everything the person narrows down lives in the
// address, so a link or a reload shows the same list.
import type { InvoiceListItem, InvoiceListTab } from '@billjack/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { isApiError, useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Button,
  Combobox,
  DataTable,
  DataTableLead,
  DataTableLoadMore,
  DataTableSub,
  DateInput,
  EmptyState,
  Input,
  ListPage,
  LockMark,
  PageHeader,
  PageHeaderAside,
  PageHeaderStats,
  StatusBadge,
  Tabs,
  toast,
  daysBetween,
  formatDate,
  type DataTableColumn,
  type SortDirection,
} from '../../ui/index.ts';
import {
  contactNameOptions,
  contactSearchOptions,
  exportPath,
  invoiceListOptions,
  invoiceSummaryOptions,
  useCreateDraft,
} from './api.ts';
import { today } from './dates.ts';
import { invoiceText } from './invoices.messages.ts';
import {
  readListSearch,
  writeListSearch,
  type InvoiceSort,
  type ListSearch,
} from './search-params.ts';
import { badgeOf } from './status.ts';

const getRowId = (row: InvoiceListItem) => row.id;

/** Typing into a field is not a shortcut. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role=dialog], [role=alertdialog], [role=listbox], [role=menu]') !== null
  );
}

const TAB_LABEL = {
  all: 'tabAll',
  draft: 'tabDraft',
  open: 'tabOpen',
  overdue: 'tabOverdue',
  partially_paid: 'tabPartiallyPaid',
  paid: 'tabPaid',
  cancelled: 'tabCancelled',
} as const satisfies Record<InvoiceListTab, string>;

const NO_HITS = {
  all: 'noHitsAll',
  draft: 'noHitsDraft',
  open: 'noHitsOpen',
  overdue: 'noHitsOverdue',
  partially_paid: 'noHitsPartiallyPaid',
  paid: 'noHitsPaid',
  cancelled: 'noHitsCancelled',
} as const satisfies Record<InvoiceListTab, string>;

const SORT_KEYS = { due: 'due', number: 'number', date: 'date', gross: 'gross' } as const;

function sortOf(key: string, direction: SortDirection): InvoiceSort {
  const base =
    key === SORT_KEYS.due || key === SORT_KEYS.number || key === SORT_KEYS.gross ? key : 'date';
  return direction === 'desc' ? `-${base}` : base;
}

const ALL_CUSTOMERS = '__all';

export function InvoicesPage() {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const search = readListSearch(useSearch({ strict: false }));
  // What is typed but not yet in the address; `null` follows the address.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? search.q;
  const [customerText, setCustomerText] = useState('');
  const create = useCreateDraft();

  const setSearch = (patch: Partial<ListSearch>) => {
    void navigate({ to: '.', search: writeListSearch({ ...search, ...patch }), replace: true });
  };
  const setSearchRef = useRef(setSearch);
  useEffect(() => {
    setSearchRef.current = setSearch;
  });

  // The text goes to the address a moment after the last key.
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

  const startInvoice = () => {
    if (create.isPending) return;
    create.mutate(undefined, {
      onSuccess: (created) => {
        void navigate({ to: '/invoices/$invoiceId/edit', params: { invoiceId: created.id } });
      },
      onError: () => {
        toast({ tone: 'critical', title: invoiceText('createFailed') });
      },
    });
  };
  const startRef = useRef(startInvoice);
  useEffect(() => {
    startRef.current = startInvoice;
  });

  useEffect(() => {
    if (!canWrite) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      startRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [canWrite]);

  const query = useInfiniteQuery(invoiceListOptions(client, search));
  const summary = useQuery(invoiceSummaryOptions(client, search));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const counts = summary.data?.counts;

  const customers = useQuery(contactSearchOptions(client, customerText));
  const chosenName = useQuery({
    ...contactNameOptions(client, search.contactId),
    enabled: search.contactId !== '',
  });
  const customerOptions = useMemo(() => {
    const found = (customers.data?.items ?? []).map((contact) => ({
      value: contact.id,
      label: contact.displayName,
      ...(contact.number ? { meta: contact.number } : {}),
    }));
    const chosen =
      search.contactId !== '' && !found.some((option) => option.value === search.contactId)
        ? [{ value: search.contactId, label: chosenName.data ?? '…' }]
        : [];
    return [{ value: ALL_CUSTOMERS, label: invoiceText('customerFilterAll') }, ...chosen, ...found];
  }, [customers.data, chosenName.data, search.contactId]);

  const sortKey = search.sort.replace('-', '');
  const sortDirection: SortDirection = search.sort.startsWith('-') ? 'desc' : 'asc';
  const now = today();

  const columns = useMemo<readonly DataTableColumn<InvoiceListItem>[]>(
    () => [
      {
        key: 'status',
        header: invoiceText('colStatus'),
        cell: (row) => (
          <>
            <StatusBadge status={badgeOf(row)} />
            {row.isOverdue && row.dueDate ? (
              <DataTableSub>
                {invoiceText('overdueSince', { count: Math.max(daysBetween(row.dueDate, now), 0) })}
              </DataTableSub>
            ) : null}
          </>
        ),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'due',
        header: invoiceText('colDue'),
        cell: (row) => (row.dueDate ? formatDate(row.dueDate) : '–'),
        sortable: true,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'number',
        header: invoiceText('colNumber'),
        cell: (row) =>
          row.finalizedAt ? (
            <DataTableLead primary>
              <LockMark label={invoiceText('lockedLabel')} /> {row.number}
            </DataTableLead>
          ) : (
            <DataTableLead>{invoiceText('draftNumber')}</DataTableLead>
          ),
        sortable: true,
        nowrap: true,
        stack: 'lead',
      },
      {
        key: 'customer',
        header: invoiceText('colCustomer'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.recipientName ?? invoiceText('noCustomer')}</DataTableLead>
            <DataTableSub>{row.subject ?? invoiceText('noSubject')}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'foot',
      },
      {
        key: 'date',
        header: invoiceText('colDate'),
        cell: (row) => (row.invoiceDate ? formatDate(row.invoiceDate) : '–'),
        sortable: true,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'gross',
        header: invoiceText('colAmount'),
        cell: (row) => <Amount value={row.grossCents} />,
        align: 'end',
        sortable: true,
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'open',
        header: invoiceText('colOpen'),
        cell: (row) => (row.finalizedAt ? <Amount value={row.openCents} /> : '–'),
        align: 'end',
        nowrap: true,
        stack: false,
      },
    ],
    [now],
  );

  const tabItems = (Object.keys(TAB_LABEL) as InvoiceListTab[]).map((tab) => ({
    value: tab,
    label: invoiceText(TAB_LABEL[tab]),
    count: counts?.[tab] ?? 0,
    ...(tab === 'overdue' ? { countTone: 'critical' as const } : {}),
    countLabel: invoiceText('tabCountLabel', { count: counts?.[tab] ?? 0 }),
  }));

  const header = (
    <PageHeader
      title={invoiceText('listTitle')}
      subtitle={
        summary.data ? (
          <PageHeaderStats
            items={[
              { label: invoiceText('sumOpen'), value: <Amount value={summary.data.openCents} /> },
              {
                label: invoiceText('sumOverdue'),
                value: <Amount value={summary.data.overdueCents} />,
              },
            ]}
          />
        ) : undefined
      }
      aside={
        <PageHeaderAside
          actions={
            <>
              <Button variant="secondary" icon={Download} asChild>
                <a href={exportPath(client, search)} download>
                  {invoiceText('exportCsv')}
                </a>
              </Button>
              {canWrite ? (
                <Button
                  variant="primary"
                  icon={Plus}
                  shortcut="N"
                  loading={create.isPending}
                  onClick={startInvoice}
                >
                  {invoiceText('create')}
                </Button>
              ) : null}
            </>
          }
        />
      }
    />
  );

  const filtering =
    search.q !== '' ||
    search.tab !== 'all' ||
    search.from !== '' ||
    search.to !== '' ||
    search.contactId !== '';
  const loaded = query.isSuccess;
  const noInvoices = loaded && !filtering && items.length === 0;
  const failedFirst = query.isError && query.data === undefined;
  const fetchNext = () => {
    void query.fetchNextPage();
  };
  const reset = () => {
    setDraft(null);
    setSearch({ q: '', tab: 'all', from: '', to: '', contactId: '' });
  };

  const table = failedFirst ? (
    <EmptyState
      kind="error"
      title={invoiceText('errorTitle')}
      description={
        isApiError(query.error) && query.error.isNetworkError ? undefined : invoiceText('errorText')
      }
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch();
          }}
        >
          {invoiceText('retry')}
        </Button>
      }
    />
  ) : noInvoices ? (
    <EmptyState
      kind="first-run"
      title={invoiceText('emptyTitle')}
      description={invoiceText('emptyText')}
      actions={
        canWrite ? (
          <Button variant="primary" icon={Plus} loading={create.isPending} onClick={startInvoice}>
            {invoiceText('create')}
          </Button>
        ) : undefined
      }
    />
  ) : loaded && items.length === 0 ? (
    <EmptyState
      kind="no-results"
      icon={Search}
      title={
        search.q !== ''
          ? invoiceText('noHitsTitle', { query: search.q })
          : invoiceText(NO_HITS[search.tab])
      }
      description={search.q !== '' ? invoiceText('noHitsText') : invoiceText('noHitsFilterText')}
      actions={
        <Button variant="secondary" onClick={reset}>
          {invoiceText('resetFilters')}
        </Button>
      }
    />
  ) : (
    <DataTable
      label={invoiceText('tableLabel')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        query.isPending
          ? { kind: 'loading', what: invoiceText('tablePlural') }
          : query.isFetchNextPageError
            ? { kind: 'retry', message: invoiceText('errorTitle'), onRetry: fetchNext }
            : { kind: 'ready' }
      }
      sort={{
        key: sortKey,
        direction: sortDirection,
        onChange: (next) => {
          setSearch({ sort: sortOf(next.key, next.direction) });
        },
      }}
      onRowOpen={(row) => {
        if (row.finalizedAt) {
          void navigate({ to: '/invoices/$invoiceId', params: { invoiceId: row.id } });
        } else {
          void navigate({ to: '/invoices/$invoiceId/edit', params: { invoiceId: row.id } });
        }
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
          aria-label={invoiceText('tabsLabel')}
          items={tabItems}
          value={search.tab}
          onValueChange={(value) => {
            setSearch({ tab: readListSearch({ tab: value }).tab });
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
            aria-label={invoiceText('searchLabel')}
            placeholder={invoiceText('searchPlaceholder')}
            value={text}
            onChange={(event) => {
              setDraft(event.target.value);
            }}
          />
          <DateInput
            size="sm"
            mode="range"
            className="w-date-range"
            aria-label={invoiceText('periodLabel')}
            value={{
              from: search.from === '' ? null : search.from,
              to: search.to === '' ? null : search.to,
            }}
            onValueChange={(range) => {
              setSearch({ from: range.from ?? '', to: range.to ?? '' });
            }}
          />
          <Combobox
            size="sm"
            className="w-search-field"
            aria-label={invoiceText('customerFilterLabel')}
            placeholder={invoiceText('customerFilterPlaceholder')}
            options={customerOptions}
            value={search.contactId === '' ? ALL_CUSTOMERS : search.contactId}
            onSearch={setCustomerText}
            loading={customers.isFetching}
            onValueChange={(value) => {
              setSearch({ contactId: value === ALL_CUSTOMERS ? '' : value });
            }}
          />
        </>
      }
      table={table}
    />
  );
}
