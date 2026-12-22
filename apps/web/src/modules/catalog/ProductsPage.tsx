// The list of products (SCR-63): kind tabs, search, sortable columns, "Mehr laden". Tabs, search
// and sorting live in the address, so a link or a reload shows the same list. A row opens the sheet.
import type { Product, ProductKind } from '@billjack/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Amount,
  Badge,
  Button,
  Checkbox,
  DataTable,
  DataTableLead,
  DataTableSub,
  DataTableLoadMore,
  EmptyState,
  Input,
  ListPage,
  PageHeader,
  PageHeaderAside,
  Tabs,
  type DataTableColumn,
  type SortDirection,
} from '../../ui/index.ts';
import { productListOptions } from './api.ts';
import { catalogText } from './catalog.messages.ts';
import { ProductSheet } from './components/ProductSheet.tsx';
import { readListSearch, writeListSearch, type ListSearch } from './search-params.ts';

const getRowId = (row: Product) => row.id;

/** Typing into a field is not a shortcut. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role=dialog], [role=alertdialog], [role=listbox], [role=menu]') !== null
  );
}

/** `/products/new`: the list with the sheet "Produkt anlegen" open (command and shortcut target). */
export function NewProductPage() {
  return <ProductsPage startCreating />;
}

type SheetState = { product?: Product; initialName?: string };

export function ProductsPage({ startCreating = false }: { startCreating?: boolean }) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const search = readListSearch(useSearch({ strict: false }));
  // What is typed but not yet in the address; `null` follows the address.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? search.q;
  const savedRef = useRef(false);
  const [sheet, setSheet] = useState<SheetState | null>(startCreating ? {} : null);

  const setSearch = (patch: Partial<ListSearch>) => {
    void navigate({
      to: '.',
      search: writeListSearch({ ...search, ...patch }),
      replace: true,
    });
  };

  // The timer below must not restart on every render, so it reaches the newest `setSearch`
  // through a ref.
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

  useEffect(() => {
    if (!canWrite) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'n' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTyping(event.target)) return;
      event.preventDefault();
      setSheet({});
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [canWrite]);

  const query = useInfiniteQuery(
    productListOptions(client, {
      q: search.q,
      ...(search.kind !== 'all' ? { kind: search.kind } : {}),
      archived: search.archived ? 'include' : 'exclude',
      sort: search.sort,
    }),
  );
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);

  const sortKey = search.sort.replace('-', '');
  const sortDirection: SortDirection = search.sort.startsWith('-') ? 'desc' : 'asc';

  const columns = useMemo<readonly DataTableColumn<Product>[]>(
    () => [
      {
        key: 'number',
        header: catalogText('colNumber'),
        cell: (row) => row.number ?? catalogText('noNumber'),
        sortable: true,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: catalogText('colName'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.name}</DataTableLead>
            {row.archivedAt !== null ? (
              <>
                {' '}
                <Badge variant="plain" tone="muted">
                  {catalogText('archivedBadge')}
                </Badge>
              </>
            ) : null}
            {row.description ? <DataTableSub>{row.description}</DataTableSub> : null}
          </>
        ),
        sortable: true,
        stack: 'lead',
      },
      {
        key: 'unit',
        header: catalogText('colUnit'),
        cell: (row) => row.unit ?? catalogText('noUnit'),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'price',
        header: catalogText('colPrice'),
        cell: (row) => <Amount value={row.priceCents} />,
        align: 'end',
        sortable: true,
        nowrap: true,
        stack: 'foot',
      },
    ],
    [],
  );

  const tabItems = [
    { value: 'all', label: catalogText('tabAll') },
    { value: 'service', label: catalogText('tabService') },
    { value: 'article', label: catalogText('tabArticle') },
  ];

  const header = (
    <PageHeader
      title={catalogText('listTitle')}
      aside={
        canWrite ? (
          <PageHeaderAside
            actions={
              <Button
                variant="primary"
                icon={Plus}
                shortcut="N"
                onClick={() => {
                  setSheet({});
                }}
              >
                {catalogText('create')}
              </Button>
            }
          />
        ) : undefined
      }
    />
  );

  const filtering = search.q !== '' || search.kind !== 'all';
  const loaded = query.isSuccess;
  const noProducts = loaded && !filtering && items.length === 0 && !search.archived;

  const failedFirst = query.isError && query.data === undefined;
  const fetchNext = () => {
    void query.fetchNextPage();
  };

  const table = failedFirst ? (
    <EmptyState
      kind="error"
      title={catalogText('errorTitle')}
      description={catalogText('errorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch();
          }}
        >
          {catalogText('retry')}
        </Button>
      }
    />
  ) : noProducts ? (
    <EmptyState
      kind="first-run"
      title={catalogText('emptyTitle')}
      description={catalogText('emptyText')}
      actions={
        canWrite ? (
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setSheet({});
            }}
          >
            {catalogText('create')}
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
          ? catalogText('noHitsTitle', { query: search.q })
          : noHitsTabTitle(search.kind)
      }
      description={search.q !== '' ? catalogText('noHitsText') : catalogText('noHitsKindText')}
      actions={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(null);
              setSearch({ q: '', kind: 'all' });
            }}
          >
            {catalogText('resetSearch')}
          </Button>
          {canWrite && search.q !== '' ? (
            <Button
              variant="primary"
              onClick={() => {
                setSheet({ initialName: search.q });
              }}
            >
              {catalogText('noHitsCreate', { query: search.q })}
            </Button>
          ) : null}
        </>
      }
    />
  ) : (
    <DataTable
      label={catalogText('tableLabel')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        query.isPending
          ? { kind: 'loading', what: catalogText('tablePlural') }
          : query.isFetchNextPageError
            ? { kind: 'retry', message: catalogText('errorTitle'), onRetry: fetchNext }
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
        setSheet({ product: row });
      }}
    >
      {query.hasNextPage ? (
        <DataTableLoadMore loading={query.isFetchingNextPage} onLoadMore={fetchNext} />
      ) : null}
    </DataTable>
  );

  return (
    <>
      <ListPage
        header={header}
        tabs={
          <Tabs
            aria-label={catalogText('tabsLabel')}
            items={tabItems}
            value={search.kind}
            onValueChange={(value) => {
              setSearch({ kind: readListSearch({ kind: value }).kind });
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
              aria-label={catalogText('searchLabel')}
              placeholder={catalogText('searchPlaceholder')}
              value={text}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <Checkbox
              label={catalogText('showArchived')}
              checked={search.archived}
              onCheckedChange={(checked) => {
                setSearch({ archived: checked });
              }}
            />
          </>
        }
        table={table}
      />
      {sheet ? (
        <ProductSheet
          // A new key per product: the form starts fresh when another row is opened.
          key={sheet.product?.id ?? 'new'}
          product={sheet.product}
          initialName={sheet.initialName}
          onClose={() => {
            setSheet(null);
            if (startCreating && !savedRef.current) {
              void navigate({ to: '/products', replace: true });
            }
          }}
          onSaved={() => {
            savedRef.current = true;
            if (startCreating) void navigate({ to: '/products', replace: true });
          }}
        />
      ) : null}
    </>
  );
}

function sortOf(key: string, direction: SortDirection): ListSearch['sort'] {
  const base = key === 'number' ? 'number' : key === 'price' ? 'price' : 'name';
  return direction === 'desc' ? `-${base}` : base;
}

/** "Keine Dienstleistungen gefunden"; the tab "Alle" has its own sentence. */
function noHitsTabTitle(kind: 'all' | ProductKind): string {
  return kind === 'all'
    ? catalogText('noHitsAllTitle')
    : catalogText('noHitsKindTitle', {
        kind: catalogText(kind === 'service' ? 'tabService' : 'tabArticle'),
      });
}
