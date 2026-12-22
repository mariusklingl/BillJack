import { CircleCheck, Ellipsis, FileX, Send, TriangleAlert } from 'lucide-react';
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  defineGallery,
  forced,
  GalleryColumn,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { Badge, StatusBadge, type Status } from '../../primitives/Badge/index.ts';
import { Button, IconButton } from '../../primitives/Button/index.ts';
import { Amount } from '../../primitives/Amount/index.ts';
import { LockMark } from '../../primitives/LockMark/index.ts';
import { DataTable } from './DataTable.tsx';
import { DataTableLead, DataTableSub } from './DataTableCells.tsx';
import { DataTableHiddenNote, DataTablePagination, DataTableStack } from './DataTableParts.tsx';
import type { DataTableColumn, DataTableSort } from './types.ts';

function Money({ cents, of, void: isVoid }: { cents: number; of?: number; void?: boolean }) {
  return (
    <Amount
      value={cents}
      {...(of === undefined ? {} : { of })}
      {...(isVoid ? { variant: 'void' as const } : {})}
    />
  );
}

type Invoice = {
  id: string;
  number: string;
  customer: string;
  product: string;
  status: Status;
  due: string;
  openCents: number;
  of?: number;
  isVoid?: boolean;
};

const INVOICES: readonly Invoice[] = [
  {
    id: 'a',
    number: 'RE-2046',
    customer: 'Praxis Dr. Albers',
    product: 'Hosting Plan S',
    status: 'overdue',
    due: '02.06.2027',
    openCents: 12000,
  },
  {
    id: 'b',
    number: 'RE-2047',
    customer: 'Bäckerei Sonnenkorn',
    product: 'Wartung & Hosting Basic',
    status: 'partiallyPaid',
    due: '05.06.2027',
    openCents: 9,
    of: 3999,
  },
  {
    id: 'c',
    number: 'RE-2044',
    customer: 'Bäckerei Sonnenkorn',
    product: 'Wartung & Hosting Basic',
    status: 'open',
    due: '21.06.2027',
    openCents: 3999,
  },
  {
    id: 'd',
    number: 'RE-2045',
    customer: 'Tischlerei Holzwerk GmbH',
    product: 'Website-Relaunch',
    status: 'open',
    due: '30.06.2027',
    openCents: 207000,
  },
  {
    id: 'e',
    number: 'RE-2042',
    customer: 'Praxis Dr. Albers',
    product: 'korrigiert durch GU-1003',
    status: 'cancelled',
    due: '–',
    openCents: 12000,
    isVoid: true,
  },
];

const lock = <LockMark className="me-1.5" />;

const INVOICE_COLUMNS: readonly DataTableColumn<Invoice>[] = [
  {
    key: 'number',
    header: 'Nr.',
    cell: (row) => (
      <DataTableLead primary>
        {lock}
        {row.number}
      </DataTableLead>
    ),
    nowrap: true,
    footer: undefined,
    stack: 'lead',
  },
  {
    key: 'customer',
    header: 'Kunde',
    cell: (row) => (
      <>
        {row.customer}
        <DataTableSub>{row.product}</DataTableSub>
      </>
    ),
    footer: 'Summe',
    footerRowHeader: true,
    stack: 'meta',
  },
  {
    key: 'status',
    header: 'Status',
    cell: (row) => <StatusBadge status={row.status} />,
    footer: <DataTableSub>4 offene Rechnungen</DataTableSub>,
    stack: 'foot',
  },
  {
    key: 'due',
    header: 'Fällig',
    cell: (row) => row.due,
    sortable: true,
    nowrap: true,
    stack: 'meta',
  },
  {
    key: 'open',
    header: 'Offen',
    cell: (row) => (
      <Money
        cents={row.openCents}
        {...(row.of === undefined ? {} : { of: row.of })}
        {...(row.isVoid ? { void: true } : {})}
      />
    ),
    align: 'end',
    sortable: true,
    footer: <Money cents={223008} />,
    stack: 'amount',
  },
];

const getInvoiceId = (row: Invoice) => row.id;
const invoiceNumber = (row: Invoice) => row.number;

function RowActions({ row }: { row: Invoice }) {
  return (
    <>
      {row.status === 'overdue' ? (
        <Button size="sm" variant="quiet" icon={Send}>
          Erinnern
        </Button>
      ) : null}
      <IconButton
        size="sm"
        variant="quiet"
        icon={Ellipsis}
        label={`Weitere Aktionen für ${row.number}`}
      />
    </>
  );
}

// The sort header of "Offen" shows its hover (the forced state is set on the column).
const NORMAL_COLUMNS = INVOICE_COLUMNS.map((column) =>
  column.key === 'open' ? { ...column, ...forced('hover') } : column,
);

const renderRowActions = (row: Invoice) => <RowActions row={row} />;

function Normal() {
  const [sort, setSort] = useState<Pick<DataTableSort, 'key' | 'direction'>>({
    key: 'due',
    direction: 'asc',
  });
  const [selected, setSelected] = useState<string[]>(['d']);
  const [page, setPage] = useState(1);
  return (
    <DataTable
      label="Rechnungen"
      columns={NORMAL_COLUMNS}
      data={INVOICES}
      getRowId={getInvoiceId}
      selection={{
        mode: 'multiple',
        selectedIds: selected,
        onChange: setSelected,
        rowLabel: (row) => row.number,
      }}
      sort={{ ...sort, onChange: setSort }}
      rowActions={{ render: (row) => <RowActions row={row} /> }}
      onRowOpen={() => undefined}
      rowProps={(row) => (row.id === 'a' ? forced('hover') : row.id === 'c' ? forced('focus') : {})}
    >
      <DataTablePagination
        page={page}
        pageSize={25}
        total={142}
        what="Rechnungen"
        selectedCount={selected.length}
        onPageChange={setPage}
      />
    </DataTable>
  );
}

type Movement = {
  id: string;
  date: string;
  partner: string;
  purpose: string;
  cents: number;
  hint: ReactNode;
};

const MOVEMENTS: readonly Movement[] = [
  {
    id: 'm1',
    date: '11.06.',
    partner: 'Bäckerei Sonnenkorn',
    purpose: '„RE 2044 Wartung Hosting“',
    cents: 3999,
    hint: (
      <Badge variant="plain" tone="positive" icon={CircleCheck}>
        sicher
      </Badge>
    ),
  },
  {
    id: 'm2',
    date: '10.06.',
    partner: 'Cloudhost AG',
    purpose: '„Rechnung 88213“ · Lastschrift',
    cents: -3031,
    hint: (
      <Badge variant="plain" tone="accent" icon={CircleCheck}>
        wahrscheinlich
      </Badge>
    ),
  },
  {
    id: 'm3',
    date: '09.06.',
    partner: 'Pixelsoft Inc.',
    purpose: 'Kartenzahlung · 11,90 USD',
    cents: -1040,
    hint: (
      <Badge variant="plain" icon={FileX}>
        Kein Beleg
      </Badge>
    ),
  },
  {
    id: 'm4',
    date: '04.06.',
    partner: 'Bäckerei Sonnenkorn',
    purpose: '„Re.-2047“ · Überweisung',
    cents: 3990,
    hint: (
      <Badge variant="plain" tone="warning" icon={TriangleAlert}>
        Betrag weicht ab
      </Badge>
    ),
  },
];

const MOVEMENT_COLUMNS: readonly DataTableColumn<Movement>[] = [
  { key: 'date', header: 'Datum', cell: (row) => row.date },
  {
    key: 'partner',
    header: 'Partner · Zweck',
    cell: (row) => (
      <>
        <span className="font-semibold">{row.partner}</span>
        <DataTableSub>{row.purpose}</DataTableSub>
      </>
    ),
  },
  { key: 'amount', header: 'Betrag', cell: (row) => <Money cents={row.cents} />, align: 'end' },
  { key: 'hint', header: 'Vorschlag / Hinweis', cell: (row) => row.hint },
];

function Queue() {
  const [current, setCurrent] = useState<string[]>(['m1']);
  return (
    <DataTable
      label="Offene Bewegungen"
      density="compact"
      columns={MOVEMENT_COLUMNS}
      data={MOVEMENTS}
      getRowId={(row) => row.id}
      selection={{ mode: 'single', selectedIds: current, onChange: setCurrent }}
      onRowOpen={() => undefined}
      rowProps={(row) => (row.id === 'm3' ? forced('hover') : {})}
    >
      <div className="mt-3">
        <DataTableHiddenNote count={6} onShow={() => undefined} />
      </div>
    </DataTable>
  );
}

const LONG_COLUMNS: readonly DataTableColumn<Invoice>[] = [
  {
    key: 'number',
    header: 'Nr.',
    cell: (row) => (
      <DataTableLead primary>
        {lock}
        {row.number}
      </DataTableLead>
    ),
    nowrap: true,
  },
  {
    key: 'customer',
    header: 'Kunde',
    cell: (row) => (
      <>
        <DataTableLead primary>{row.customer}</DataTableLead>
        <DataTableSub>{row.product}</DataTableSub>
      </>
    ),
    footer: <DataTableSub>3 Rechnungen</DataTableSub>,
  },
  { key: 'status', header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { key: 'due', header: 'Fällig', cell: (row) => row.due, nowrap: true },
  {
    key: 'open',
    header: 'Betrag',
    cell: (row) => <Money cents={row.openCents} />,
    align: 'end',
    footer: <Money cents={123333333} />,
  },
];

const LONG: readonly Invoice[] = [
  {
    id: 'l1',
    number: 'RE-2049',
    customer: 'Gemeinschaftspraxis für Physiotherapie und Rehabilitation Kiel-Holtenau Nord GbR',
    product: 'Jahresabrechnung',
    status: 'open',
    due: '30.07.2027',
    openCents: 123456789,
  },
  {
    id: 'l2',
    number: 'RE-2043',
    customer: 'Tischlerei Holzwerk GmbH',
    product: 'Abschlag – verrechnet mit RE-2045',
    status: 'paid',
    due: '15.03.2027',
    openCents: 0,
  },
  {
    id: 'l3',
    number: 'GU-1004',
    customer: 'Praxis Dr. Albers',
    product: 'Rechnungskorrektur zu RE-2040',
    status: 'cancelled',
    due: '–',
    openCents: -123456,
  },
];

type Todo = {
  id: string;
  kind: 'payment' | 'receipt';
  date: string;
  partner: string;
  purpose: string;
  cents: number;
  missing: string;
};
const TODOS: readonly Todo[] = [
  {
    id: 't1',
    kind: 'payment',
    date: '10.06.2027',
    partner: 'Cloudhost AG',
    purpose: '„Rechnung 88213“ · Lastschrift',
    cents: -3031,
    missing: 'Kein Beleg',
  },
  {
    id: 't2',
    kind: 'payment',
    date: '09.06.2027',
    partner: 'Pixelsoft Inc.',
    purpose: 'Kartenzahlung · 11,90 USD',
    cents: -1040,
    missing: 'Kein Beleg',
  },
  {
    id: 't3',
    kind: 'receipt',
    date: '12.06.2027',
    partner: 'Fachbuchhandlung Kiel',
    purpose: 'Beleg K-55120',
    cents: 3490,
    missing: 'Keine Zahlung',
  },
  {
    id: 't4',
    kind: 'receipt',
    date: '13.06.2027',
    partner: 'Coworking Förde',
    purpose: 'Tagesticket',
    cents: 2500,
    missing: 'Keine Zahlung',
  },
];
const TODO_COLUMNS: readonly DataTableColumn<Todo>[] = [
  { key: 'date', header: 'Datum', cell: (row) => row.date, nowrap: true },
  {
    key: 'partner',
    header: 'Partner · Zweck',
    cell: (row) => (
      <>
        <DataTableLead primary>{row.partner}</DataTableLead>
        <DataTableSub>{row.purpose}</DataTableSub>
      </>
    ),
  },
  { key: 'amount', header: 'Betrag', cell: (row) => <Money cents={row.cents} />, align: 'end' },
  {
    key: 'missing',
    header: 'Was fehlt',
    cell: (row) => (
      <Badge variant="plain" icon={FileX}>
        {row.missing}
      </Badge>
    ),
  },
];

type Line = {
  id: string;
  line?: string;
  code?: string;
  label: string;
  level: 0 | 1 | 2;
  open?: boolean;
  count?: number;
  cents: number;
  link?: string;
  date?: string;
};
const TREE: readonly Line[] = [
  {
    id: 'z49',
    line: '49',
    code: '223',
    label: 'Beiträge, Gebühren, Abgaben, Versicherungen',
    level: 0,
    open: false,
    count: 2,
    cents: 22690,
  },
  {
    id: 'z50',
    line: '50',
    code: '228',
    label: 'Laufende EDV-Kosten',
    level: 0,
    open: true,
    count: 11,
    cents: 26343,
  },
  { id: 'z50a', label: 'Hosting & Domains', level: 1, open: false, count: 6, cents: 21143 },
  { id: 'z50b', label: 'Software, Abos & Lizenzen', level: 1, open: true, count: 5, cents: 5200 },
  { id: 'b1', label: 'Pixelsoft Inc.', date: '13.01.', link: 'B-2027-004', level: 2, cents: 1040 },
  { id: 'b2', label: 'Pixelsoft Inc.', date: '13.02.', link: 'B-2027-019', level: 2, cents: 1040 },
  { id: 'z50c', label: 'Fortbildungskosten', level: 1, count: 0, cents: 0 },
  {
    id: 'z60',
    line: '60',
    code: '183',
    label: 'Übrige Betriebsausgaben',
    level: 0,
    open: false,
    count: 5,
    cents: 2450,
  },
];
const TREE_COLUMNS: readonly DataTableColumn<Line>[] = [
  { key: 'line', header: 'Zeile', cell: (row) => row.line ?? '', align: 'end' },
  {
    key: 'code',
    header: 'Kz',
    cell: (row) => <span className="text-muted">{row.code ?? ''}</span>,
    align: 'end',
  },
  {
    key: 'label',
    header: 'Bezeichnung',
    cell: (row) =>
      row.level === 2 ? (
        <span className="flex items-baseline justify-between gap-4">
          <span>
            <span className="text-muted">{row.date}</span> · {row.label}
          </span>
          <a href="#beleg" className="text-accent-text hover:underline">
            {row.link}
          </a>
        </span>
      ) : (
        <span className={row.level === 0 ? 'font-semibold' : undefined}>{row.label}</span>
      ),
  },
  {
    key: 'count',
    header: 'Buchungen',
    cell: (row) => <span className="text-muted">{row.level === 2 ? '' : row.count}</span>,
    align: 'end',
  },
  { key: 'cents', header: 'Betrag', cell: (row) => <Money cents={row.cents} />, align: 'end' },
];

function Tree() {
  const [open, setOpen] = useState<Record<string, boolean>>({ z50: true, z50b: true });
  const visible = useMemo(() => {
    const out: Line[] = [];
    let hide: 0 | 1 | null = null;
    let parent: Line | undefined;
    for (const row of TREE) {
      if (row.level === 0) {
        hide = null;
        parent = row;
        out.push(row);
        if (!(open[row.id] ?? false)) hide = 0;
        continue;
      }
      if (hide === 0) continue;
      if (row.level === 1) {
        parent = row;
        hide = null;
        out.push(row);
        if (!(open[row.id] ?? false) && row.count) hide = 1;
        continue;
      }
      if (hide === 1 || !parent) continue;
      out.push(row);
    }
    return out;
  }, [open]);
  return (
    <DataTable
      label="Betriebsausgaben 2027"
      columns={TREE_COLUMNS}
      data={visible}
      getRowId={(row) => row.id}
      tree={{
        column: 'label',
        level: (row) => row.level,
        expanded: (row) => (row.level === 2 || !row.count ? undefined : (open[row.id] ?? false)),
        onToggle: (row) => {
          setOpen((current) => ({ ...current, [row.id]: !(current[row.id] ?? false) }));
        },
      }}
    />
  );
}

/** 1 000 rows, drawn on demand; the time from click to painted rows is shown. */
function Thousand() {
  const [rows, setRows] = useState(0);
  const [started, setStarted] = useState<number | null>(null);
  const [took, setTook] = useState<number | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const data = useMemo<readonly Invoice[]>(
    () =>
      Array.from({ length: 1000 }, (_, index) => ({
        id: `p${String(index)}`,
        number: `RE-${String(3000 + index)}`,
        customer: `Beispielkunde ${String(index + 1)}`,
        product: 'Hosting Plan S',
        status: 'open' as const,
        due: '30.06.2027',
        openCents: 1000 + index,
      })),
    [],
  );
  const startedRef = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (rows > 0 && startedRef.current !== null) {
      const begin = startedRef.current;
      requestAnimationFrame(() => {
        setTook(Math.round(performance.now() - begin));
      });
      startedRef.current = null;
    }
  }, [rows, started]);
  return (
    <GalleryColumn>
      <div className="flex items-center gap-3">
        <Button
          onClick={() => {
            startedRef.current = performance.now();
            setStarted(performance.now());
            setTook(null);
            setRows(1000);
          }}
        >
          1 000 Zeilen anzeigen
        </Button>
        {rows > 0 ? (
          <Button
            variant="quiet"
            onClick={() => {
              startedRef.current = performance.now();
              setStarted(performance.now());
              setSelected(selected.length ? [] : data.map((row) => row.id));
              setTook(null);
            }}
          >
            Alle auswählen / abwählen
          </Button>
        ) : null}
        {took !== null ? (
          <span
            role="status"
            className="text-meta text-muted"
            data-measure={took}
          >{`${String(took)} ms bis zum gezeichneten Bild`}</span>
        ) : null}
      </div>
      {rows > 0 ? (
        <DataTable
          label="1 000 Rechnungen"
          density="compact"
          columns={INVOICE_COLUMNS}
          data={data}
          getRowId={getInvoiceId}
          selection={{
            mode: 'multiple',
            selectedIds: selected,
            onChange: setSelected,
            rowLabel: invoiceNumber,
          }}
          rowActions={{ render: renderRowActions }}
        />
      ) : null}
    </GalleryColumn>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Normal (Zeile 44) · Auswahl · sortiert nach „Fällig“ · Summe · Paginierung · Kopf „Offen“ hover, Zeile 1 hover, Zeile 3 Fokus, Zeile 4 gewählt">
        <Normal />
      </GallerySection>
      <GallerySection title="Kompakt (Zeile 32) · Warteschlange · gewählte Zeile mit Marke · Hinweiszeile">
        <Queue />
      </GallerySection>
      <GallerySection title="Leitspalte einzeilig mit Auslassung · Nummer und Datum ohne Umbruch · lange Beträge · Zeilenaktionen immer sichtbar">
        <DataTable
          label="Rechnungen mit langen Werten"
          columns={LONG_COLUMNS}
          data={LONG}
          getRowId={getInvoiceId}
          rowActions={{ visible: 'always', render: (row) => <RowActions row={row} /> }}
        />
      </GallerySection>
      <GallerySection title="Gruppenzeilen – je Gruppe ein tbody mit Bezeichnung, Anzahl und Summe bzw. Nebenaktion (kompakt)">
        <DataTable
          label="Zu erledigen"
          density="compact"
          columns={TODO_COLUMNS}
          data={TODOS}
          getRowId={(row) => row.id}
          groups={{
            key: (row) => row.kind,
            label: (key) => (key === 'payment' ? 'Zahlungen ohne Beleg' : 'Belege ohne Zahlung'),
            aside: (key, rows) =>
              key === 'payment' ? (
                <Money cents={rows.reduce((sum, row) => sum + row.cents, 0)} />
              ) : (
                <Button variant="quiet" size="sm">
                  Zuordnen …
                </Button>
              ),
          }}
        />
      </GallerySection>
      <GallerySection title="Aufklappbare Zeilen – Ebene 0 (EÜR-Zeile) › 1 (Kategorie) › 2 (Buchung) · Knopf mit aria-expanded · Zeile ohne Unterzeilen fluchtet">
        <Tree />
      </GallerySection>
      <GallerySection title="Listenform für schmale Breiten (390) – ein Block je Eintrag, ganze Zeile öffnet das Detail">
        <GallerySlot>
          <DataTableStack
            label="Rechnungen"
            columns={INVOICE_COLUMNS}
            data={INVOICES.slice(0, 3)}
            getRowId={getInvoiceId}
            rowHref={(row) => `#${row.id}`}
          />
        </GallerySlot>
      </GallerySection>
      <GallerySection title="Fehlerzeile am Ende – Nachladen fehlgeschlagen, vorhandene Zeilen bleiben stehen">
        <DataTable
          label="Bewegungen"
          density="compact"
          columns={MOVEMENT_COLUMNS.slice(0, 3)}
          data={MOVEMENTS.slice(0, 2)}
          getRowId={(row) => row.id}
          state={{
            kind: 'retry',
            message: 'Weitere Bewegungen konnten nicht geladen werden.',
            onRetry: () => undefined,
          }}
        />
      </GallerySection>
      <GallerySection title="Zustände: lädt · leer · Fehler">
        <div className="grid grid-cols-3 items-start gap-6">
          <DataTable
            label="Rechnungen"
            columns={INVOICE_COLUMNS.filter((c) => ['number', 'customer', 'open'].includes(c.key))}
            data={[]}
            getRowId={getInvoiceId}
            state={{ kind: 'loading', what: 'Rechnungen', rows: 3 }}
          />
          <DataTable
            label="Rechnungen"
            columns={INVOICE_COLUMNS.filter((c) => ['number', 'customer', 'open'].includes(c.key))}
            data={[]}
            getRowId={getInvoiceId}
            state={{
              kind: 'empty',
              title: 'Keine Rechnungen in „Überfällig“',
              description: 'Alles pünktlich bezahlt.',
              action: (
                <Button variant="quiet" size="sm">
                  Filter zurücksetzen
                </Button>
              ),
            }}
          />
          <DataTable
            label="Rechnungen"
            columns={INVOICE_COLUMNS.filter((c) => ['number', 'customer', 'open'].includes(c.key))}
            data={[]}
            getRowId={getInvoiceId}
            state={{
              kind: 'error',
              title: 'Rechnungen konnten nicht geladen werden',
              description: 'Der Server ist gerade nicht erreichbar. Deine Daten sind sicher.',
              onRetry: () => undefined,
            }}
          />
        </div>
      </GallerySection>
      <GallerySection title="Messung – 1 000 Zeilen (kompakt, mit Auswahl und Aktionen); wird erst auf Knopfdruck gezeichnet">
        <Thousand />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'DataTable',
  summary:
    'Tabelle (TanStack Table) · normal/kompakt · Auswahl mehrfach/einzeln · Sortierung · Zeilenaktionen · Summe · Paginierung · Gruppen · aufklappbar · Listenform · lädt/leer/Fehler',
  Gallery,
});
