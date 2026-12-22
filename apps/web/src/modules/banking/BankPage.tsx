// The movements of the bank and cash accounts (SCR-40): account tabs, status tabs, search, period,
// sortable columns, a summary under the list. The filters live in the address.
import type { PaymentAccount, Transaction } from '@billjack/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Landmark, Pencil, Plus, Search, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Banner,
  Button,
  DataTable,
  DataTableLead,
  DataTableLoadMore,
  DataTableSub,
  DateInput,
  EmptyState,
  formatDate,
  formatMoney,
  Input,
  ListPage,
  PageHeader,
  PageHeaderAside,
  PageHeaderStats,
  Tabs,
  type DataTableColumn,
  type SortDirection,
} from '../../ui/index.ts';
import { accountsOptions, transactionListOptions, transactionSummaryOptions } from './api.ts';
import { bankText, TYPE_TEXT } from './bank.messages.ts';
import { AccountSheet } from './components/AccountSheet.tsx';
import { RecordSheet } from './components/RecordSheet.tsx';
import { StateBadge } from './components/StateBadge.tsx';
import { TransactionSheet } from './components/TransactionSheet.tsx';
import { readListSearch, writeListSearch, type ListSearch } from './search-params.ts';
import { todayIso } from './today.ts';

const getRowId = (row: Transaction) => row.id;
const ALL = 'all';

/** Typing into a field is not a shortcut. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role=dialog], [role=alertdialog], [role=listbox], [role=menu]') !== null
  );
}

type Sheet =
  | { kind: 'record' }
  | { kind: 'account'; account?: PaymentAccount; initialKind?: 'bank' | 'cash' }
  | { kind: 'transaction'; id: string };

/** `/bank/record`: the list with the sheet "Bewegung erfassen" open (command target). */
export function RecordTransactionPage() {
  return <BankPage startRecording />;
}

export function BankPage({ startRecording = false }: { startRecording?: boolean }) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const search = readListSearch(useSearch({ strict: false }));
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? search.q;
  const [sheet, setSheet] = useState<Sheet | null>(startRecording ? { kind: 'record' } : null);

  const setSearch = (patch: Partial<ListSearch>) => {
    void navigate({ to: '/bank', search: writeListSearch({ ...search, ...patch }), replace: true });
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

  const goImport = () => {
    void navigate({
      to: '/bank/import',
      search: search.account ? { account: search.account } : {},
    });
  };
  const goImportRef = useRef(goImport);
  useEffect(() => {
    goImportRef.current = goImport;
  });
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'i' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      goImportRef.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [canWrite]);

  const accountsQuery = useQuery(accountsOptions(client));
  const accounts = useMemo(
    () => accountsQuery.data?.accounts.filter((account) => account.kind !== 'private') ?? [],
    [accountsQuery.data],
  );
  const selected = accounts.find((account) => account.id === search.account);
  const scope = selected ? [selected] : accounts;

  const list = useInfiniteQuery(transactionListOptions(client, search));
  const summary = useQuery(transactionSummaryOptions(client, search));
  const items = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data]);

  const hasBank = accounts.some((account) => account.kind === 'bank');
  const openCount = scope.reduce((sum, account) => sum + account.openCount, 0);
  const balance = scope.reduce((sum, account) => sum + account.balanceCents, 0);
  const lastImport = scope.reduce<string | null>(
    (latest, account) =>
      account.lastImportAt !== null && (latest === null || account.lastImportAt > latest)
        ? account.lastImportAt
        : latest,
    null,
  );
  const differing = scope.filter(
    (account) =>
      account.bankBalanceDifferenceCents !== null && account.bankBalanceDifferenceCents !== 0,
  );
  const recordable = accounts.filter((account) => account.archivedAt === null);

  const sortKey = search.sort.replace('-', '');
  const sortDirection: SortDirection = search.sort.startsWith('-') ? 'desc' : 'asc';
  const sumCents = summary.data?.sumCents ?? 0;

  const columns = useMemo<readonly DataTableColumn<Transaction>[]>(
    () => [
      {
        key: 'state',
        header: bankText('colStatus'),
        cell: (row) => <StateBadge state={row.state} />,
        nowrap: true,
        stack: 'foot',
        footerRowHeader: true,
        footer: summary.data
          ? `${bankText('sumCount', { count: summary.data.count })} · ${bankText('sumOpen', { count: summary.data.openCount })}`
          : undefined,
      },
      {
        key: 'date',
        header: bankText('colDate'),
        cell: (row) => formatDate(row.bookingDate),
        sortable: true,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: bankText('colName'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.counterpartyName ?? '–'}</DataTableLead>
            {row.reference ? <DataTableSub>{row.reference}</DataTableSub> : null}
          </>
        ),
        wrap: 'anywhere',
        stack: 'lead',
      },
      {
        key: 'type',
        header: bankText('colType'),
        cell: (row) => bankText(TYPE_TEXT[row.type]),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'amount',
        header: bankText('colAmount'),
        cell: (row) => (
          <Amount
            value={row.amountCents}
            sign="always"
            {...(row.original
              ? { original: { value: row.original.amountCents, currency: row.original.currency } }
              : {})}
          />
        ),
        align: 'end',
        sortable: true,
        nowrap: true,
        stack: 'amount',
        footer: summary.data ? <Amount value={sumCents} sign="always" /> : undefined,
      },
      {
        key: 'open',
        header: bankText('colOpen'),
        cell: (row) =>
          row.state === 'ignored' || row.openCents === 0 ? (
            '–'
          ) : (
            <Amount value={row.openCents} sign="none" weight="regular" />
          ),
        align: 'end',
        nowrap: true,
        stack: false,
      },
    ],
    [summary.data, sumCents],
  );

  const filtering =
    search.q !== '' || search.tab !== 'all' || search.from !== null || search.to !== null;
  const subtitle = (
    <>
      <PageHeaderStats
        items={[
          { label: bankText('balance'), value: <Amount value={balance} size="strong" /> },
          { label: bankText('colOpen'), value: String(openCount) },
        ]}
      />
      <span className="text-meta text-muted">
        {selected?.kind === 'cash'
          ? bankText('manualOnly')
          : lastImport
            ? bankText('lastImport', { date: formatDate(lastImport.slice(0, 10)) })
            : bankText('noImportYet')}
      </span>
    </>
  );

  const header = (
    <PageHeader
      title={bankText('listTitle')}
      subtitle={accountsQuery.isSuccess ? subtitle : undefined}
      aside={
        canWrite ? (
          <PageHeaderAside
            actions={
              <>
                {selected ? (
                  <Button
                    variant="secondary"
                    icon={Pencil}
                    onClick={() => {
                      setSheet({ kind: 'account', account: selected });
                    }}
                  >
                    {bankText('editAccount')}
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    icon={Plus}
                    onClick={() => {
                      setSheet({ kind: 'account' });
                    }}
                  >
                    {bankText('createAccount')}
                  </Button>
                )}
                <Button
                  variant="secondary"
                  onClick={() => {
                    setSheet({ kind: 'record' });
                  }}
                >
                  {bankText('recordTransaction')}
                </Button>
                {hasBank ? (
                  <Button variant="primary" icon={Upload} shortcut="I" onClick={goImport}>
                    {bankText('importCsv')}
                  </Button>
                ) : null}
              </>
            }
          />
        ) : undefined
      }
    />
  );

  const failedFirst = list.isError && list.data === undefined;
  const fetchNext = () => {
    void list.fetchNextPage();
  };

  const emptyActions = (
    <>
      {canWrite && selected?.kind !== 'cash' && hasBank ? (
        <Button variant="primary" icon={Upload} onClick={goImport}>
          {bankText('importCsv')}
        </Button>
      ) : null}
      {canWrite ? (
        <Button
          variant="secondary"
          onClick={() => {
            setSheet({ kind: 'record' });
          }}
        >
          {bankText('recordByHand')}
        </Button>
      ) : null}
    </>
  );

  const table = failedFirst ? (
    <EmptyState
      kind="error"
      title={bankText('loadError')}
      description={bankText('loadErrorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void list.refetch();
          }}
        >
          {bankText('retry')}
        </Button>
      }
    />
  ) : accountsQuery.isSuccess && !hasBank && items.length === 0 && !filtering ? (
    <EmptyState
      kind="first-run"
      icon={Landmark}
      title={bankText('emptyNoBankTitle')}
      description={bankText('emptyNoBankText')}
      actions={
        canWrite ? (
          <>
            <Button
              variant="primary"
              icon={Plus}
              onClick={() => {
                setSheet({ kind: 'account', initialKind: 'bank' });
              }}
            >
              {bankText('createBankAccount')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setSheet({ kind: 'record' });
              }}
            >
              {bankText('recordByHand')}
            </Button>
          </>
        ) : undefined
      }
    />
  ) : list.isSuccess && items.length === 0 && !filtering ? (
    <EmptyState
      kind="first-run"
      icon={Landmark}
      title={
        selected
          ? bankText('emptyAccountTitle', { account: selected.name })
          : bankText('emptyAllTitle')
      }
      description={bankText(selected?.kind === 'cash' ? 'emptyCashText' : 'emptyAccountText')}
      actions={emptyActions}
    />
  ) : list.isSuccess && items.length === 0 ? (
    <EmptyState
      kind="no-results"
      icon={Search}
      title={bankText('noHitsTitle')}
      description={bankText('noHitsText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            setDraft(null);
            setSearch({ q: '', tab: 'all', from: null, to: null });
          }}
        >
          {bankText('resetFilters')}
        </Button>
      }
    />
  ) : (
    <DataTable
      label={bankText('tableLabel')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        list.isPending
          ? { kind: 'loading', what: bankText('tablePlural') }
          : list.isFetchNextPageError
            ? { kind: 'retry', message: bankText('loadError'), onRetry: fetchNext }
            : { kind: 'ready' }
      }
      sort={{
        key: sortKey,
        direction: sortDirection,
        onChange: (next) => {
          const base = next.key === 'amount' ? 'amount' : 'date';
          setSearch({ sort: next.direction === 'desc' ? `-${base}` : base });
        },
      }}
      onRowOpen={(row) => {
        setSheet({ kind: 'transaction', id: row.id });
      }}
    >
      {list.hasNextPage ? (
        <DataTableLoadMore loading={list.isFetchingNextPage} onLoadMore={fetchNext} />
      ) : null}
    </DataTable>
  );

  const accountTabs = [
    { value: ALL, label: bankText('accountAll') },
    ...accounts.map((account) => ({ value: account.id, label: account.name })),
  ];
  const statusTabs = [
    { value: 'all', label: bankText('tabAll') },
    { value: 'open', label: bankText('tabOpen'), count: openCount },
    { value: 'allocated', label: bankText('tabAllocated') },
    { value: 'ignored', label: bankText('tabIgnored') },
  ];

  return (
    <>
      <ListPage
        header={header}
        tabs={
          // UI-CANDIDATE: ListPage takes one tab bar; the account tabs sit above the status tabs here
          // (a "KontoTabs" variant of Tabs with a balance per tab, SCR-40).
          <div className="flex flex-col gap-3">
            {differing.map((account) => (
              <Banner
                key={account.id}
                variant="inline"
                tone="warning"
                title={bankText('differenceTitle')}
              >
                {bankText('differenceText', {
                  account: account.name,
                  balance: formatMoney(account.balanceCents),
                  bank: formatMoney(account.bankBalanceCents ?? 0),
                  date: account.bankBalanceDate ? formatDate(account.bankBalanceDate) : '',
                  difference: formatMoney(account.bankBalanceDifferenceCents ?? 0),
                })}
              </Banner>
            ))}
            {accounts.length > 0 ? (
              <Tabs
                aria-label={bankText('accountsLabel')}
                items={accountTabs}
                value={selected ? selected.id : ALL}
                onValueChange={(value) => {
                  setSearch({ account: value === ALL ? null : value });
                }}
              />
            ) : null}
            <Tabs
              aria-label={bankText('statusLabel')}
              items={statusTabs}
              value={search.tab}
              onValueChange={(value) => {
                setSearch({ tab: readListSearch({ tab: value }).tab });
              }}
            />
          </div>
        }
        filters={
          <>
            <Input
              size="sm"
              type="search"
              className="w-search-field"
              icon={Search}
              aria-label={bankText('searchLabel')}
              placeholder={bankText('searchPlaceholder')}
              value={text}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <DateInput
              size="sm"
              mode="range"
              className="w-date-range"
              aria-label={bankText('periodLabel')}
              value={{ from: search.from, to: search.to }}
              onValueChange={(range) => {
                setSearch({ from: range.from, to: range.to });
              }}
            />
          </>
        }
        table={table}
      />
      {sheet?.kind === 'transaction' ? (
        <TransactionSheet
          id={sheet.id}
          accounts={accounts}
          onClose={() => {
            setSheet(null);
          }}
        />
      ) : null}
      {sheet?.kind === 'record' && accountsQuery.isSuccess ? (
        <RecordSheet
          accounts={recordable}
          initialAccountId={selected?.id}
          today={todayIso()}
          onClose={() => {
            setSheet(null);
            if (startRecording) void navigate({ to: '/bank', replace: true });
          }}
        />
      ) : null}
      {sheet?.kind === 'account' ? (
        <AccountSheet
          account={sheet.account}
          {...(sheet.initialKind ? { initialKind: sheet.initialKind } : {})}
          onClose={() => {
            setSheet(null);
          }}
        />
      ) : null}
    </>
  );
}
