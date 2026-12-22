// SCR-42: the allocation workbench. Open bank lines on the left, the suggestions and the search
// for documents on the right; everything works by keyboard (↑ ↓ line, ↵ confirm the suggestion,
// ⇧↵ confirm all sure matches, I ignore, D book directly, R rule, / search). The page decides;
// the panel and the dialogs show.
import type {
  IgnoreTransactionRequest,
  MatchCandidate,
  Suggestion,
  Transaction,
} from '@billjack/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Inbox, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Button,
  DataTable,
  DataTableLead,
  DataTableLoadMore,
  DataTableSub,
  EmptyState,
  formatDate,
  formatMoney,
  Input,
  KeyboardBar,
  PageHeader,
  Progress,
  Select,
  Sheet,
  SheetContent,
  Tabs,
  toast,
  useNarrowViewport,
  WorkbenchPage,
  type DataTableColumn,
} from '../../ui/index.ts';
import { IgnoreDialog } from '../banking/public.ts';
import { allocationText } from './allocation.messages.ts';
import {
  accountsOptions,
  categoriesOptions,
  companyOptions,
  periodLocksOptions,
  queueOptions,
  queueSummaryOptions,
  transactionOptions,
  useAllocate,
  useBookDirect,
  useIgnoreTransaction,
  useRefreshSuggestions,
  useRejectSuggestion,
} from './api.ts';
import { AllocateDialog, type AllocateTarget } from './components/AllocateDialog.tsx';
import { BulkConfirmDialog, type BulkRow } from './components/BulkConfirmDialog.tsx';
import { DirectBookingDialog } from './components/DirectBookingDialog.tsx';
import { RuleDialog } from './components/RuleDialog.tsx';
import { TransactionPanel } from './components/TransactionPanel.tsx';
import { allocationNotice, type AllocationNotice } from './errors.ts';
import { stateFromLine } from './rule-form.ts';
import {
  QUEUE_TABS,
  readQueueSearch,
  writeQueueSearch,
  type QueueSearch,
} from './search-params.ts';
import { rowSuggestionsOf, useRowSuggestions } from './use-row-suggestions.ts';
import {
  bucketOf,
  bySureness,
  hintOf,
  isOnControl,
  isTyping,
  joinWords,
  yearOf,
  type Bucket,
} from './view.ts';

const getRowId = (row: Transaction) => row.id;
const RANK: Record<Bucket, number> = { sure: 0, likely: 1, none: 2 };

type Dialog =
  | { kind: 'allocate'; targets: readonly AllocateTarget[]; suggestionId?: string }
  | { kind: 'direct'; suggestionId?: string; categoryId?: string }
  | { kind: 'rule' }
  | { kind: 'bulk' }
  | { kind: 'ignore'; problem: string | null };

const asTarget = (candidate: MatchCandidate): AllocateTarget => ({
  type: candidate.type,
  isCorrection: candidate.isCorrection,
  id: candidate.id,
  number: candidate.number,
  counterpartyName: candidate.counterpartyName,
  openCents: candidate.openCents,
  original: candidate.original ?? null,
});

export function AllocationPage() {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const narrow = useNarrowViewport();
  const search = readQueueSearch(useSearch({ strict: false }));
  const [draft, setDraft] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState<AllocationNotice | null>(null);
  const [acceptingId, setAcceptingId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const setSearch = (patch: Partial<QueueSearch>) => {
    void navigate({
      to: '/allocation',
      search: writeQueueSearch({ ...search, ...patch }),
      replace: true,
    });
  };

  // The search text of the queue is sent after a short pause.
  const setSearchRef = useRef(setSearch);
  useEffect(() => {
    setSearchRef.current = setSearch;
  });
  useEffect(() => {
    if (draft === null) return;
    const timer = window.setTimeout(() => {
      setSearchRef.current({ q: draft.trim(), tx: null });
      setDraft(null);
    }, 250);
    return () => {
      window.clearTimeout(timer);
    };
  }, [draft]);

  const accounts = useQuery(accountsOptions(client));
  const categories = useQuery(categoriesOptions(client));
  const company = useQuery({ ...companyOptions(client), enabled: canWrite });
  const locks = useQuery(periodLocksOptions(client));
  const list = useInfiniteQuery(queueOptions(client, search));
  const summaryOpen = useQuery(queueSummaryOptions(client, search, 'open'));
  const summaryAllocated = useQuery(queueSummaryOptions(client, search, 'allocated'));
  const summaryIgnored = useQuery(queueSummaryOptions(client, search, 'ignored'));
  const summaryAll = useQuery(queueSummaryOptions(client, search, 'all'));

  const fetched = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);
  const categoryList = useMemo(() => categories.data?.items ?? [], [categories.data]);

  // The first visit computes the suggestions once; reading them never writes.
  const refresh = useRefreshSuggestions();
  const refreshed = useRef(false);
  useEffect(() => {
    if (!canWrite || refreshed.current) return;
    refreshed.current = true;
    refresh.mutate(undefined);
  }, [canWrite, refresh]);

  const bySuggestions = useRowSuggestions(fetched, categoryList, true);
  const items = useMemo(() => {
    if (search.tab !== 'open') return fetched;
    const rank = (line: Transaction) => RANK[bucketOf(bySuggestions.get(line.id)?.suggestions)];
    return fetched
      .map((line, index) => ({ line, index }))
      .sort((a, b) => rank(a.line) - rank(b.line) || a.index - b.index)
      .map((entry) => entry.line);
  }, [fetched, bySuggestions, search.tab]);

  const inList = search.tx !== null ? items.find((line) => line.id === search.tx) : undefined;
  const outside = useQuery({
    ...transactionOptions(client, search.tx ?? ''),
    enabled: search.tx !== null && inList === undefined && list.isSuccess,
  });
  const current: Transaction | undefined =
    inList ?? outside.data ?? (search.tx ? undefined : items[0]);
  const currentIndex = current ? items.findIndex((line) => line.id === current.id) : -1;

  const select = (id: string | undefined, open = false) => {
    if (id === undefined) return;
    setSearch({ tx: id });
    setNotice(null);
    if (open) setSheetOpen(true);
    // The row keeps the focus after a click or ↵; the page keys need it on the page.
    queueMicrotask(() => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active.closest('tr[data-row-id]')) active.blur();
    });
  };
  const neighbour = (): string | undefined =>
    items[currentIndex + 1]?.id ?? items[currentIndex - 1]?.id;

  const lockedYears = useMemo(
    () => new Set((locks.data?.items ?? []).map((lock) => lock.taxYear)),
    [locks.data],
  );
  const lockedYear =
    current && lockedYears.has(yearOf(current.bookingDate)) ? yearOf(current.bookingDate) : null;
  const editable = canWrite && lockedYear === null;
  const limitCents = company.data?.writeoffLimitCents ?? 0;

  const allocate = useAllocate();
  const bookDirect = useBookDirect();
  const reject = useRejectSuggestion();
  const ignore = useIgnoreTransaction();

  const accept = async (suggestion: Suggestion) => {
    if (!current || !editable || acceptingId !== null) return;
    setNotice(null);
    setAcceptingId(suggestion.id);
    const next = neighbour();
    try {
      if (suggestion.proposal.kind === 'match') {
        await allocate.mutateAsync({
          transactionId: current.id,
          targets: suggestion.proposal.targets,
          suggestionId: suggestion.id,
          applyTenDayRule: true,
          note: null,
        });
        toast({ tone: 'positive', title: allocationText('accepted') });
      } else {
        await bookDirect.mutateAsync({
          transactionId: current.id,
          categoryId: suggestion.proposal.categoryId,
          suggestionId: suggestion.id,
          applyTenDayRule: false,
          note: null,
        });
        toast({ tone: 'positive', title: allocationText('acceptedDirect') });
      }
      if (search.tab === 'open') setSearch({ tx: next ?? null });
    } catch (error) {
      setNotice(allocationNotice(error));
    } finally {
      setAcceptingId(null);
    }
  };

  const rejectSuggestion = async (suggestion: Suggestion) => {
    if (!editable) return;
    setNotice(null);
    try {
      await reject.mutateAsync(suggestion.id);
      toast({ tone: 'info', title: allocationText('rejected') });
    } catch (error) {
      setNotice(allocationNotice(error));
    }
  };

  /** Ignoring asks for a reason first (R-EUR-05); taking it back does not. */
  const setIgnored = (line: Transaction, value: boolean) => {
    if (!canWrite) return;
    if (value) setDialog({ kind: 'ignore', problem: null });
    else void applyIgnore(line, null);
  };

  const applyIgnore = async (line: Transaction, request: IgnoreTransactionRequest | null) => {
    if (!canWrite) return;
    setNotice(null);
    const next = neighbour();
    try {
      await ignore.mutateAsync({ id: line.id, ignore: request });
      if (request) setDialog(null);
      toast({ tone: 'info', title: allocationText(request ? 'ignored' : 'unignored') });
      if (request && search.tab === 'open') setSearch({ tx: next ?? null });
    } catch (error) {
      const notice = allocationNotice(error);
      if (request) setDialog({ kind: 'ignore', problem: notice.title });
      else setNotice(notice);
    }
  };

  // ── the sure matches for the bulk confirmation (ALC-07) ──
  const bulkRows = useMemo<BulkRow[]>(() => {
    const rows: BulkRow[] = [];
    for (const line of items) {
      const row = bySuggestions.get(line.id);
      const best = row?.suggestions ? bySureness(row.suggestions)[0] : undefined;
      if (!row || !best || !best.bulkConfirmable || best.proposal.kind !== 'match') continue;
      const numbers = best.proposal.targets.map(
        (target) =>
          row.lookup.candidates.get(target.id)?.number ?? allocationText('suggestionUnknown'),
      );
      rows.push({
        id: best.id,
        line,
        document: joinWords(numbers),
        amountCents: best.proposal.targets.reduce((sum, target) => sum + target.amountCents, 0),
      });
    }
    return rows;
  }, [items, bySuggestions]);
  const bulkAllowed = search.tab === 'open' && canWrite && bulkRows.length > 0;
  const bulkReady = bulkRows.every((row) => {
    const resolved = bySuggestions.get(row.line.id);
    return resolved !== undefined && resolved.lookup.candidates.size > 0;
  });

  // ── keys of the page ──
  const keys = useRef<(event: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keys.current = (event) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      if (dialog !== null || isTyping(event.target)) return;
      const key = event.key;
      const move = (delta: number) => {
        const target = items[Math.max(0, currentIndex + delta)];
        if (target && currentIndex + delta >= 0) select(target.id);
      };
      if (key === 'ArrowDown' || key === 'j') {
        if (isOnControl(event.target)) return;
        event.preventDefault();
        move(1);
      } else if (key === 'ArrowUp' || key === 'k') {
        if (isOnControl(event.target)) return;
        event.preventDefault();
        move(-1);
      } else if (key === 'Enter' && event.shiftKey) {
        if (!bulkAllowed || !editable) return;
        event.preventDefault();
        setDialog({ kind: 'bulk' });
      } else if (key === 'Enter') {
        if (isOnControl(event.target) || !current || !editable) return;
        const best = bySuggestions.get(current.id)?.suggestions
          ? bySureness(bySuggestions.get(current.id)?.suggestions ?? [])[0]
          : undefined;
        if (!best) return;
        event.preventDefault();
        void accept(best);
      } else if (key === 'i' || key === 'x') {
        if (!current || !canWrite || current.state === 'ignored') return;
        event.preventDefault();
        setIgnored(current, true);
      } else if (key === 'd') {
        if (!current || !editable) return;
        event.preventDefault();
        setDialog({ kind: 'direct' });
      } else if (key === 'r') {
        if (!current || !canWrite) return;
        event.preventDefault();
        setDialog({ kind: 'rule' });
      } else if (key === '/') {
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keys.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // ── counters ──
  const total = summaryAll.data?.count ?? 0;
  const openCount = summaryOpen.data?.count ?? 0;
  const sureCount = bulkRows.length;

  const columns = useMemo<readonly DataTableColumn<Transaction>[]>(
    () => [
      {
        key: 'date',
        header: allocationText('colDate'),
        cell: (row) => formatDate(row.bookingDate),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: allocationText('colName'),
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
        header: allocationText('colAmount'),
        cell: (row) => <Amount value={row.amountCents} sign="always" />,
        align: 'end',
        nowrap: true,
        stack: 'amount',
      },
      {
        key: 'hint',
        header: allocationText('colHint'),
        cell: (row) => {
          const resolved = rowSuggestionsOf(bySuggestions, row.id);
          return hintOf(row, resolved.suggestions, resolved.lookup);
        },
        wrap: 'anywhere',
        stack: 'foot',
      },
    ],
    [bySuggestions],
  );

  const filtering = search.q !== '' || search.account !== null || search.tab !== 'open';
  const failedFirst = list.isError && list.data === undefined;
  const text = draft ?? search.q;

  const header = (
    <PageHeader
      variant="workbench"
      title={allocationText('title')}
      subtitle={
        <span className="inline-flex flex-wrap gap-x-4">
          <Link to="/allocation/lists" className="text-link">
            {allocationText('linkLists')}
          </Link>
          <Link to="/allocation/rules" className="text-link">
            {allocationText('linkRules')}
          </Link>
        </span>
      }
      aside={
        summaryAll.isSuccess && summaryOpen.isSuccess ? (
          <Progress
            align="end"
            value={Math.max(0, total - openCount)}
            max={Math.max(total, 1)}
            label={allocationText('progressLabel')}
            description={
              openCount === 0
                ? allocationText('progressAllDone')
                : sureCount > 1
                  ? allocationText('progressSure', { count: sureCount })
                  : allocationText('progressLeft', { count: openCount })
            }
          />
        ) : undefined
      }
      toolbar={
        <KeyboardBar
          aria-label={allocationText('keyboardLabel')}
          items={[
            { keys: ['↑', '↓'], label: allocationText('keyMove') },
            { keys: ['↵'], label: allocationText('keyAccept'), disabled: !editable },
            { keys: ['⇧↵'], label: allocationText('keyBulk'), disabled: !bulkAllowed },
            { keys: ['/'], label: allocationText('keySearch') },
            { keys: ['I'], label: allocationText('keyIgnore'), disabled: !canWrite },
            { keys: ['D'], label: allocationText('keyDirect'), disabled: !editable },
            { keys: ['R'], label: allocationText('keyRule'), disabled: !canWrite },
          ]}
        />
      }
    />
  );

  const filters = (
    <div className="flex flex-col gap-3">
      <Tabs
        aria-label={allocationText('statusLabel')}
        value={search.tab}
        onValueChange={(value) => {
          const tab = QUEUE_TABS.find((one) => one === value);
          if (tab) setSearch({ tab, tx: null });
        }}
        items={[
          { value: 'open', label: allocationText('tabOpen'), count: summaryOpen.data?.count },
          {
            value: 'allocated',
            label: allocationText('tabAllocated'),
            count: summaryAllocated.data?.count,
          },
          {
            value: 'ignored',
            label: allocationText('tabIgnored'),
            count: summaryIgnored.data?.count,
          },
          { value: 'all', label: allocationText('tabAll'), count: summaryAll.data?.count },
        ]}
      />
      <div className="flex flex-wrap gap-2">
        <Input
          type="search"
          icon={Search}
          aria-label={allocationText('searchLabel')}
          placeholder={allocationText('searchPlaceholder')}
          value={text}
          onChange={(event) => {
            setDraft(event.target.value);
          }}
        />
        {(accounts.data?.accounts.length ?? 0) > 1 ? (
          <Select
            aria-label={allocationText('accountLabel')}
            value={search.account ?? 'all'}
            options={[
              { value: 'all', label: allocationText('accountAll') },
              ...(accounts.data?.accounts ?? [])
                .filter((account) => account.kind !== 'private')
                .map((account) => ({ value: account.id, label: account.name })),
            ]}
            onValueChange={(value) => {
              setSearch({ account: value === 'all' ? null : value, tx: null });
            }}
          />
        ) : null}
      </div>
    </div>
  );

  const resetFilters = () => {
    setDraft(null);
    setSearch({ q: '', account: null, tab: 'open', tx: null });
  };

  const queue = failedFirst ? (
    <EmptyState
      kind="error"
      title={allocationText('loadError')}
      description={allocationText('loadErrorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void list.refetch();
          }}
        >
          {allocationText('retry')}
        </Button>
      }
    />
  ) : list.isSuccess && items.length === 0 && !filtering && summaryAll.data?.count === 0 ? (
    <EmptyState
      kind="first-run"
      icon={Inbox}
      title={allocationText('emptyNoLinesTitle')}
      description={allocationText('emptyNoLinesText')}
      actions={
        canWrite ? (
          <Link to="/bank/import" className="text-link">
            {allocationText('emptyImport')}
          </Link>
        ) : undefined
      }
    />
  ) : list.isSuccess && items.length === 0 && !filtering ? (
    <EmptyState
      kind="done"
      title={allocationText('emptyOpenTitle')}
      description={allocationText('emptyOpenText')}
    />
  ) : list.isSuccess && items.length === 0 ? (
    <EmptyState
      kind="no-results"
      icon={Search}
      title={allocationText('emptyNoHitsTitle')}
      description={allocationText('emptyNoHitsText')}
      actions={
        <Button variant="secondary" onClick={resetFilters}>
          {allocationText('resetFilters')}
        </Button>
      }
    />
  ) : (
    <DataTable
      label={allocationText('tableLabel')}
      density="compact"
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        list.isPending
          ? { kind: 'loading', what: allocationText('tablePlural') }
          : list.isFetchNextPageError
            ? {
                kind: 'retry',
                message: allocationText('loadError'),
                onRetry: () => {
                  void list.fetchNextPage();
                },
              }
            : { kind: 'ready' }
      }
      selection={{
        mode: 'single',
        selectedIds: current ? [current.id] : [],
        onChange: (ids) => {
          select(ids[0], narrow);
        },
      }}
      {...(search.tab === 'open'
        ? {
            groups: {
              key: (row: Transaction) => bucketOf(bySuggestions.get(row.id)?.suggestions),
              label: (key: string) =>
                allocationText(
                  key === 'sure' ? 'groupSure' : key === 'likely' ? 'groupLikely' : 'groupNone',
                ),
              aside: (key: string) =>
                key === 'sure' && bulkAllowed && sureCount > 0 ? (
                  <Button
                    variant="quiet"
                    size="sm"
                    shortcut="⇧↵"
                    onClick={() => {
                      setDialog({ kind: 'bulk' });
                    }}
                  >
                    {allocationText(sureCount === 1 ? 'bulkOne' : 'bulkAll', { count: sureCount })}
                  </Button>
                ) : null,
            },
          }
        : {})}
    >
      {list.hasNextPage ? (
        <DataTableLoadMore
          loading={list.isFetchingNextPage}
          onLoadMore={() => {
            void list.fetchNextPage();
          }}
        />
      ) : null}
    </DataTable>
  );

  const accountName =
    accounts.data?.accounts.find((account) => account.id === current?.accountId)?.name ?? null;

  const panel = current ? (
    <TransactionPanel
      key={current.id}
      line={current}
      accountName={accountName}
      suggestions={rowSuggestionsOf(bySuggestions, current.id)}
      categories={categoryList}
      canWrite={canWrite}
      lockedYear={lockedYear ?? notice?.lockedYear ?? null}
      notice={notice?.lockedYear ? null : notice}
      acceptingId={acceptingId}
      searchRef={searchRef}
      onAccept={(suggestion) => {
        void accept(suggestion);
      }}
      onReject={(suggestion) => {
        void rejectSuggestion(suggestion);
      }}
      onAllocate={(candidates) => {
        setDialog({ kind: 'allocate', targets: candidates.map(asTarget) });
      }}
      onDirect={() => {
        setDialog({ kind: 'direct' });
      }}
      onIgnore={(value) => {
        setIgnored(current, value);
      }}
      onRule={() => {
        setDialog({ kind: 'rule' });
      }}
    />
  ) : (
    <EmptyState
      kind="no-results"
      title={allocationText('panelEmptyTitle')}
      description={allocationText('panelEmptyText')}
    />
  );

  const done = () => {
    const next = neighbour();
    setDialog(null);
    if (search.tab === 'open') setSearch({ tx: next ?? null });
    void queryClient.invalidateQueries({ queryKey: ['allocation'] });
  };

  return (
    <>
      <WorkbenchPage
        header={header}
        filters={filters}
        queue={queue}
        panel={panel}
        narrowHint={<p className="text-meta m-0 text-muted">{allocationText('narrowHint')}</p>}
      />
      {narrow && sheetOpen && current ? (
        <Sheet
          open
          onOpenChange={(open) => {
            if (!open) setSheetOpen(false);
          }}
        >
          <SheetContent title={allocationText('title')}>{panel}</SheetContent>
        </Sheet>
      ) : null}
      {dialog?.kind === 'ignore' && current ? (
        <IgnoreDialog
          income={current.amountCents > 0}
          busy={ignore.isPending}
          problem={dialog.problem}
          onConfirm={(request) => {
            void applyIgnore(current, request);
          }}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'allocate' && current ? (
        <AllocateDialog
          line={current}
          targets={dialog.targets}
          suggestionId={dialog.suggestionId}
          writeoffLimitCents={limitCents}
          onClose={() => {
            setDialog(null);
          }}
          onDone={done}
        />
      ) : null}
      {dialog?.kind === 'direct' && current ? (
        <DirectBookingDialog
          line={current}
          categories={categoryList}
          suggestionId={dialog.suggestionId}
          initialCategoryId={dialog.categoryId ?? null}
          onClose={() => {
            setDialog(null);
          }}
          onDone={done}
        />
      ) : null}
      {dialog?.kind === 'rule' && current ? (
        <RuleDialog
          ruleId={null}
          initial={stateFromLine(current)}
          origin={allocationText('ruleFromTransaction', {
            name: current.counterpartyName ?? allocationText('panelNoName'),
            date: formatDate(current.bookingDate),
            amount: formatMoney(current.amountCents),
          })}
          categories={categoryList}
          onClose={() => {
            setDialog(null);
          }}
          onSaved={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'bulk' ? (
        <BulkConfirmDialog
          rows={bulkRows}
          loading={!bulkReady}
          onClose={() => {
            setDialog(null);
          }}
          onDone={() => {
            setDialog(null);
          }}
        />
      ) : null}
    </>
  );
}
