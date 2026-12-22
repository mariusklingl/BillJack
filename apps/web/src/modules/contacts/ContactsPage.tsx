// The list of contacts (SCR-60): role tabs with counts, search, sortable columns, "Mehr laden".
// Tabs, search and sorting live in the address, so a link or a reload shows the same list.
import type { ContactListItem, ContactRole } from '@billjack/contracts';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useApiClient, useCan } from '../../api/index.ts';
import {
  Badge,
  Button,
  Checkbox,
  DataTable,
  DataTableLead,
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
import { contactListOptions } from './api.ts';
import { ContactSheet } from './components/ContactSheet.tsx';
import { contactText } from './contacts.messages.ts';
import { readListSearch, writeListSearch, type ListSearch } from './search-params.ts';

const getRowId = (row: ContactListItem) => row.id;

/** Typing into a field is not a shortcut. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) ||
    target.closest('[role=dialog], [role=alertdialog], [role=listbox], [role=menu]') !== null
  );
}

/** `/contacts/new`: the list with the sheet "Kontakt anlegen" open (command and shortcut target). */
export function NewContactPage() {
  return <ContactsPage startCreating />;
}

export function ContactsPage({ startCreating = false }: { startCreating?: boolean }) {
  const client = useApiClient();
  const canWrite = useCan('write');
  const navigate = useNavigate();
  const search = readListSearch(useSearch({ strict: false }));
  // What is typed but not yet in the address; `null` follows the address.
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? search.q;
  const savedRef = useRef(false);
  const [sheet, setSheet] = useState<{ initialName?: string } | null>(startCreating ? {} : null);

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
    contactListOptions(client, {
      q: search.q,
      ...(search.tab !== 'all' ? { role: search.tab } : {}),
      archived: search.archived ? 'include' : 'exclude',
      sort: search.sort,
    }),
  );
  const items = useMemo(() => query.data?.pages.flatMap((page) => page.items) ?? [], [query.data]);
  const counts = query.data?.pages[0]?.counts;

  const sortKey = search.sort.replace('-', '');
  const sortDirection: SortDirection = search.sort.startsWith('-') ? 'desc' : 'asc';

  const columns = useMemo<readonly DataTableColumn<ContactListItem>[]>(
    () => [
      {
        key: 'kind',
        header: contactText('colKind'),
        cell: (row) => contactText(row.kind === 'person' ? 'kindPerson' : 'kindOrganization'),
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'number',
        header: contactText('colNumber'),
        cell: (row) => row.number ?? '–',
        sortable: true,
        nowrap: true,
        stack: 'meta',
      },
      {
        key: 'name',
        header: contactText('colName'),
        cell: (row) => (
          <>
            <DataTableLead primary>{row.displayName}</DataTableLead>
            {row.archived ? (
              <>
                {' '}
                <Badge variant="plain" tone="muted">
                  {contactText('archivedBadge')}
                </Badge>
              </>
            ) : null}
          </>
        ),
        sortable: true,
        stack: 'lead',
      },
      {
        key: 'city',
        header: contactText('colCity'),
        cell: (row) => row.city ?? '–',
        stack: 'meta',
      },
      {
        key: 'email',
        header: contactText('colEmail'),
        cell: (row) => <DataTableLead>{row.billingEmail ?? '–'}</DataTableLead>,
        stack: 'foot',
      },
    ],
    [],
  );

  const tabItems = [
    { value: 'all', label: contactText('tabAll'), count: counts?.all ?? 0 },
    { value: 'customer', label: contactText('tabCustomer'), count: counts?.customer ?? 0 },
    { value: 'supplier', label: contactText('tabSupplier'), count: counts?.supplier ?? 0 },
    { value: 'partner', label: contactText('tabPartner'), count: counts?.partner ?? 0 },
    { value: 'lead', label: contactText('tabLead'), count: counts?.lead ?? 0 },
  ];

  const header = (
    <PageHeader
      title={contactText('listTitle')}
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
                {contactText('create')}
              </Button>
            }
          />
        ) : undefined
      }
    />
  );

  const filtering = search.q !== '' || search.tab !== 'all';
  const loaded = query.isSuccess;
  const noContacts = loaded && !filtering && items.length === 0 && !search.archived;

  const failedFirst = query.isError && query.data === undefined;
  const fetchNext = () => {
    void query.fetchNextPage();
  };

  const table = failedFirst ? (
    <EmptyState
      kind="error"
      title={contactText('errorTitle')}
      description={contactText('errorText')}
      actions={
        <Button
          variant="secondary"
          onClick={() => {
            void query.refetch();
          }}
        >
          {contactText('retry')}
        </Button>
      }
    />
  ) : noContacts ? (
    <EmptyState
      kind="first-run"
      title={contactText('emptyTitle')}
      description={contactText('emptyText')}
      actions={
        canWrite ? (
          <Button
            variant="primary"
            icon={Plus}
            onClick={() => {
              setSheet({});
            }}
          >
            {contactText('create')}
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
          ? contactText('noHitsTitle', { query: search.q })
          : noHitsTabTitle(search.tab)
      }
      description={
        search.q !== ''
          ? contactText('noHitsText', { total: counts?.all ?? 0 })
          : contactText('noHitsRoleText')
      }
      actions={
        <>
          <Button
            variant="secondary"
            onClick={() => {
              setDraft(null);
              setSearch({ q: '', tab: 'all' });
            }}
          >
            {contactText('resetSearch')}
          </Button>
          {canWrite && search.q !== '' ? (
            <Button
              variant="primary"
              onClick={() => {
                setSheet({ initialName: search.q });
              }}
            >
              {contactText('noHitsCreate', { query: search.q })}
            </Button>
          ) : null}
        </>
      }
    />
  ) : (
    <DataTable
      label={contactText('tableLabel')}
      columns={columns}
      data={items}
      getRowId={getRowId}
      state={
        query.isPending
          ? { kind: 'loading', what: contactText('tablePlural') }
          : query.isFetchNextPageError
            ? { kind: 'retry', message: contactText('errorTitle'), onRetry: fetchNext }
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
        void navigate({ to: '/contacts/$contactId', params: { contactId: row.id } });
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
            aria-label={contactText('tabsLabel')}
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
              aria-label={contactText('searchLabel')}
              placeholder={contactText('searchPlaceholder')}
              value={text}
              onChange={(event) => {
                setDraft(event.target.value);
              }}
            />
            <Checkbox
              label={contactText('showArchived')}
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
        <ContactSheet
          initialName={sheet.initialName}
          onClose={() => {
            setSheet(null);
            if (startCreating && !savedRef.current) {
              void navigate({ to: '/contacts', replace: true });
            }
          }}
          onSaved={(saved) => {
            savedRef.current = true;
            void navigate({ to: '/contacts/$contactId', params: { contactId: saved.id } });
          }}
        />
      ) : null}
    </>
  );
}

function sortOf(key: string, direction: SortDirection): ListSearch['sort'] {
  const base = key === 'number' ? 'number' : 'name';
  return direction === 'desc' ? `-${base}` : base;
}

const TAB_MESSAGE = {
  customer: 'tabCustomer',
  supplier: 'tabSupplier',
  partner: 'tabPartner',
  lead: 'tabLead',
} as const satisfies Record<ContactRole, string>;

/** "Keine Lieferanten gefunden": the tab names are plurals, the role names are not. */
function noHitsTabTitle(tab: 'all' | ContactRole): string {
  return tab === 'all'
    ? contactText('noHitsAllTitle')
    : contactText('noHitsRoleTitle', { role: contactText(TAB_MESSAGE[tab]) });
}
