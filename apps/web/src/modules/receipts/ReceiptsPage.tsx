// The list of receipts (SCR-30): status tabs with counts, expense/income switch, search, period
// and category filter, the upload area in the head and "Mehr laden". Everything the person narrows
// down lives in the address, so a link or a reload shows the same list. Several files can be
// dropped at once; every file is a call of its own (see `upload-queue.ts`).
import {
  MAX_UPLOAD_BYTES,
  type ReceiptDirection,
  type ReceiptListItem,
  type ReceiptListTab,
} from '@billjack/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Download, FileUp, Paperclip, Plus, Search } from 'lucide-react';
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
  Icon,
  Input,
  ListPage,
  LockMark,
  PageHeader,
  PageHeaderAside,
  PageHeaderStats,
  SegmentedControl,
  StatusBadge,
  Tabs,
  UploadZone,
  daysBetween,
  formatBytes,
  formatDate,
  toast,
  type DataTableColumn,
  type SortDirection,
} from '../../ui/index.ts';
import {
  categoriesOptions,
  exportPath,
  receiptListOptions,
  receiptSummaryOptions,
  RECEIPTS_KEY,
  uploadReceiptFile,
  useCreateDraft,
} from './api.ts';
import { openFilePicker, UploadPanel, uploadHint } from './components/UploadPanel.tsx';
import { SelfMadeSheet } from './components/SelfMadeSheet.tsx';
import { today } from './dates.ts';
import { rememberEInvoiceReading, RECEIPT_UPLOAD_ACCEPT } from './e-invoice.ts';
import { receiptText } from './receipts.messages.ts';
import {
  readListSearch,
  writeListSearch,
  type ListSearch,
  type ReceiptSort,
} from './search-params.ts';
import { badgeOf } from './status.ts';
import { UPLOAD_REQUEST_EVENT, takeUploadRequest } from './upload-request.ts';
import { useUploadQueue } from './upload-queue.ts';

const getRowId = (row: ReceiptListItem) => row.id;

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
} as const satisfies Record<ReceiptListTab, string>;

const NO_HITS = {
  all: 'noHitsAll',
  draft: 'noHitsDraft',
  open: 'noHitsOpen',
  overdue: 'noHitsOverdue',
  partially_paid: 'noHitsPartiallyPaid',
  paid: 'noHitsPaid',
  cancelled: 'noHitsCancelled',
} as const satisfies Record<ReceiptListTab, string>;

const SORT_KEYS = { date: 'date', gross: 'gross', due: 'due' } as const;

function sortOf(key: string, direction: SortDirection): ReceiptSort {
  const base = key === SORT_KEYS.gross || key === SORT_KEYS.due ? key : 'date';
  return direction === 'desc' ? `-${base}` : base;
}

const ALL_CATEGORIES = '__all';
const MAX_SIZE_TEXT = formatBytes(MAX_UPLOAD_BYTES).replace(/^(\d+),0 /, '$1 ');

export function ReceiptsPage() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const search = readListSearch(useSearch({ strict: false }));
  // What is typed but not yet in the address; `null` follows the address.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? search.q;
  const create = useCreateDraft();
  const [selfMadeOpen, setSelfMadeOpen] = useState(false);
  const uploadArea = useRef<HTMLDivElement>(null);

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

  const queue = useUploadQueue({
    send: async (file) => {
      const result = await uploadReceiptFile(client, file, search.direction);
      rememberEInvoiceReading(queryClient, result);
      return result;
    },
    maxSizeText: MAX_SIZE_TEXT,
    onUploaded: () => {
      void queryClient.invalidateQueries({ queryKey: RECEIPTS_KEY });
    },
    onSettled: ({ files, receiptIds }) => {
      const [only] = receiptIds;
      if (files === 1 && receiptIds.length === 1 && only !== undefined) {
        void navigate({ to: '/receipts/$receiptId', params: { receiptId: only } });
      } else if (receiptIds.length > 0) {
        setSearchRef.current({ tab: 'draft' });
      }
    },
  });

  const startBlank = () => {
    if (create.isPending) return;
    create.mutate(
      { source: 'manual', direction: search.direction },
      {
        onSuccess: (created) => {
          void navigate({ to: '/receipts/$receiptId', params: { receiptId: created.id } });
        },
        onError: () => {
          toast({ tone: 'critical', title: receiptText('createFailed') });
        },
      },
    );
  };

  const pick = () => {
    openFilePicker(uploadArea.current);
  };
  const pickRef = useRef(pick);
  useEffect(() => {
    pickRef.current = pick;
  });

  // The key `U` and the command "Beleg hochladen" open the file dialog.
  useEffect(() => {
    if (!canWrite) return;
    if (takeUploadRequest()) pickRef.current();
    const onRequest = () => {
      if (takeUploadRequest()) pickRef.current();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'u' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      pickRef.current();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener(UPLOAD_REQUEST_EVENT, onRequest);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener(UPLOAD_REQUEST_EVENT, onRequest);
    };
  }, [canWrite]);

  const query = useInfiniteQuery(receiptListOptions(client, search));
  const summary = useQuery(receiptSummaryOptions(client, search));
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const counts = summary.data?.counts;
  const openSum =
    search.direction === 'expense' ? summary.data?.openExpenseCents : summary.data?.openIncomeCents;

  const categories = useQuery(categoriesOptions(client));
  const categoryOptions = useMemo(
    () => [
      { value: ALL_CATEGORIES, label: receiptText('categoryFilterAll') },
      ...(categories.data?.items ?? [])
        .filter(
          (category) => category.direction === 'neutral' || category.direction === search.direction,
        )
        .map((category) => ({ value: category.id, label: category.name })),
    ],
    [categories.data, search.direction],
  );

  const sortKey = search.sort.replace('-', '');
  const sortDirection: SortDirection = search.sort.startsWith('-') ? 'desc' : 'asc';
  const now = today();

  const columns = useMemo<readonly DataTableColumn<ReceiptListItem>[]>(
    () => [
      {
        key: 'status',
        header: receiptText('colStatus'),
        cell: (row) => (
          <>
            <StatusBadge status={badgeOf(row)} />
            {row.isOverdue && row.dueDate ? (
              <DataTableSub>
                {receiptText('overdueSince', {
                  count: Math.max(daysBetween(row.dueDate, now), 0),
                })}
              </DataTableSub>
            ) : null}
          </>
        ),
        nowrap: true,
        stack: 'meta',
        footer: receiptText('sumLabel'),
        footerRowHeader: true,
      },
      {
        key: 'date',
        header: receiptText('colDate'),
        cell: (row) => (row.receiptDate ? formatDate(row.receiptDate) : '–'),
        sortable: true,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'counterparty',
        header: receiptText('colCounterparty'),
        cell: (row) => (
          <>
            <DataTableLead primary>
              {row.finalizedAt ? (
                <>
                  <LockMark label={receiptText('lockedLabel')} />{' '}
                </>
              ) : null}
              {row.counterpartyName ?? receiptText('noCounterparty')}
            </DataTableLead>
            <DataTableSub>{row.number ?? receiptText('noNumber')}</DataTableSub>
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
        ...(counts === undefined
          ? {}
          : { footer: receiptText('sumOpenReceipts', { count: counts.open }) }),
      },
      {
        key: 'category',
        header: receiptText('colCategory'),
        cell: (row) =>
          row.itemCount > 1
            ? receiptText('itemsCount', { count: row.itemCount })
            : (row.categoryName ?? '–'),
        wrap: 'anywhere',
        stack: 'foot',
      },
      {
        key: 'gross',
        header: receiptText('colAmount'),
        cell: (row) =>
          row.status === 'draft' && row.grossCents === 0 ? '–' : <Amount value={row.grossCents} />,
        align: 'end',
        sortable: true,
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'open',
        header: receiptText('colOpen'),
        cell: (row) => (row.finalizedAt ? <Amount value={row.openCents} /> : '–'),
        align: 'end',
        nowrap: true,
        stack: false,
        ...(openSum === undefined ? {} : { footer: <Amount value={openSum} /> }),
      },
      {
        key: 'file',
        header: receiptText('colFile'),
        cell: (row) =>
          row.hasFile ? (
            <Icon icon={Paperclip} size="sm" label={receiptText('hasFile')} />
          ) : (
            <span className="text-hint">–</span>
          ),
        align: 'end',
        nowrap: true,
        stack: false,
      },
    ],
    [now, counts, openSum],
  );

  const tabItems = (Object.keys(TAB_LABEL) as ReceiptListTab[]).map((tab) => ({
    value: tab,
    label: receiptText(TAB_LABEL[tab]),
    count: counts?.[tab] ?? 0,
    ...(tab === 'overdue' ? { countTone: 'critical' as const } : {}),
    countLabel: receiptText('tabCountLabel', { count: counts?.[tab] ?? 0 }),
  }));

  const header = (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={receiptText('listTitle')}
        subtitle={
          summary.data ? (
            <PageHeaderStats
              items={[
                {
                  label: receiptText('sumOpenExpense'),
                  value: <Amount value={summary.data.openExpenseCents} />,
                },
                {
                  label: receiptText('sumOpenIncome'),
                  value: <Amount value={summary.data.openIncomeCents} />,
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
                    {receiptText('exportCsv')}
                  </a>
                </Button>
                {canWrite ? (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setSelfMadeOpen(true);
                      }}
                    >
                      {receiptText('selfMade')}
                    </Button>
                    <Button
                      variant="secondary"
                      icon={Plus}
                      loading={create.isPending}
                      onClick={startBlank}
                    >
                      {receiptText('withoutFile')}
                    </Button>
                    <Button variant="primary" icon={FileUp} shortcut="U" onClick={pick}>
                      {receiptText('upload')}
                    </Button>
                  </>
                ) : null}
              </>
            }
          />
        }
      />
      {canWrite ? <UploadPanel queue={queue} /> : null}
    </div>
  );

  const filtering =
    search.q !== '' ||
    search.tab !== 'all' ||
    search.from !== '' ||
    search.to !== '' ||
    search.categoryId !== '';
  const loaded = query.isSuccess;
  const noReceipts =
    loaded && !filtering && items.length === 0 && (counts === undefined || counts.all === 0);
  const failedFirst = query.isError && query.data === undefined;
  const fetchNext = () => {
    void query.fetchNextPage();
  };
  const reset = () => {
    setDraft(null);
    setSearch({ q: '', tab: 'all', from: '', to: '', categoryId: '' });
  };

  const table = failedFirst ? (
    <EmptyState
      kind="error"
      title={receiptText('errorTitle')}
      description={
        isApiError(query.error) && query.error.isNetworkError ? undefined : receiptText('errorText')
      }
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch();
          }}
        >
          {receiptText('retry')}
        </Button>
      }
    />
  ) : noReceipts ? (
    <EmptyState
      kind="first-run"
      title={
        search.direction === 'income' ? receiptText('emptyIncomeTitle') : receiptText('emptyTitle')
      }
      description={receiptText('emptyText')}
      actions={
        canWrite ? (
          <>
            <Button variant="primary" icon={FileUp} onClick={pick}>
              {receiptText('upload')}
            </Button>
            <Button variant="secondary" loading={create.isPending} onClick={startBlank}>
              {receiptText('withoutFile')}
            </Button>
          </>
        ) : undefined
      }
    />
  ) : loaded && items.length === 0 ? (
    <EmptyState
      kind="no-results"
      icon={Search}
      title={
        search.q !== ''
          ? receiptText('noHitsTitle', { query: search.q })
          : receiptText(NO_HITS[search.tab])
      }
      description={search.q !== '' ? receiptText('noHitsText') : receiptText('noHitsFilterText')}
      actions={
        <Button variant="secondary" onClick={reset}>
          {receiptText('resetFilters')}
        </Button>
      }
    />
  ) : (
    <DataTable
      label={receiptText('tableLabel')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        query.isPending
          ? { kind: 'loading', what: receiptText('tablePlural') }
          : query.isFetchNextPageError
            ? { kind: 'retry', message: receiptText('errorTitle'), onRetry: fetchNext }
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
        void navigate({ to: '/receipts/$receiptId', params: { receiptId: row.id } });
      }}
    >
      {query.hasNextPage ? (
        <DataTableLoadMore loading={query.isFetchingNextPage} onLoadMore={fetchNext} />
      ) : null}
    </DataTable>
  );

  return (
    <div className="relative" ref={uploadArea}>
      <ListPage
        header={header}
        tabs={
          <Tabs
            aria-label={receiptText('tabsLabel')}
            items={tabItems}
            value={search.tab}
            onValueChange={(value) => {
              setSearch({ tab: readListSearch({ tab: value }).tab });
            }}
          />
        }
        filters={
          <>
            <SegmentedControl
              aria-label={receiptText('directionLabel')}
              value={search.direction}
              items={[
                { value: 'expense', label: receiptText('directionExpense') },
                { value: 'income', label: receiptText('directionIncome') },
              ]}
              onValueChange={(value) => {
                const direction: ReceiptDirection = value === 'income' ? 'income' : 'expense';
                setSearch({ direction, categoryId: '' });
              }}
            />
            <Input
              size="sm"
              type="search"
              className="w-search-field"
              icon={Search}
              aria-label={receiptText('searchLabel')}
              placeholder={receiptText('searchPlaceholder')}
              value={text}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <DateInput
              size="sm"
              mode="range"
              className="w-date-range"
              aria-label={receiptText('periodLabel')}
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
              aria-label={receiptText('categoryFilterLabel')}
              placeholder={receiptText('categoryFilterPlaceholder')}
              options={categoryOptions}
              value={search.categoryId === '' ? ALL_CATEGORIES : search.categoryId}
              onValueChange={(value) => {
                setSearch({ categoryId: value === ALL_CATEGORIES ? '' : value });
              }}
            />
          </>
        }
        table={table}
      />
      {canWrite ? (
        <UploadZone
          variant="page"
          accept={RECEIPT_UPLOAD_ACCEPT}
          hint={uploadHint()}
          maxSize={MAX_UPLOAD_BYTES}
          onFiles={(accepted, rejected) => {
            queue.add(accepted, rejected);
          }}
        />
      ) : null}
      {selfMadeOpen ? (
        <SelfMadeSheet
          direction={search.direction}
          onClose={() => {
            setSelfMadeOpen(false);
          }}
          onCreated={(id) => {
            setSelfMadeOpen(false);
            void navigate({ to: '/receipts/$receiptId', params: { receiptId: id } });
          }}
        />
      ) : null}
    </div>
  );
}
