import { Plus } from 'lucide-react';
import { EmptyState } from '../../patterns/EmptyState/index.ts';
import { useState } from 'react';
import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { DataTable, type DataTableColumn } from '../../patterns/DataTable/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Input } from '../../primitives/Input/index.ts';
import { Skeleton, SkeletonStatus } from '../../primitives/Skeleton/index.ts';
import { Tabs } from '../../primitives/Tabs/index.ts';
import { ErrorBanner, SampleHeader } from '../_gallery-parts/parts.tsx';
import { ListPage } from './ListPage.tsx';

type Row = { id: string; number: string; customer: string };
const ROWS: readonly Row[] = [
  { id: 'a', number: 'RE-1001', customer: 'Musterfirma GmbH' },
  { id: 'b', number: 'RE-1002', customer: 'Beispiel AG' },
  { id: 'c', number: 'RE-1003', customer: 'Demo Studio' },
];
const COLUMNS: readonly DataTableColumn<Row>[] = [
  { key: 'number', header: 'Nr.', cell: (row) => row.number },
  { key: 'customer', header: 'Kunde', cell: (row) => row.customer },
];
const getId = (row: Row) => row.id;
const TABS = [
  { value: 'all', label: 'Alle', count: 3 },
  { value: 'open', label: 'Offen', count: 2 },
  { value: 'late', label: 'Überfällig', count: 1, countTone: 'critical' as const },
];

const header = (
  <SampleHeader title="Rechnungen" action={<Button icon={Plus}>Rechnung schreiben</Button>} />
);
const toolbar = {
  tabs: <Tabs aria-label="Rechnungen nach Status" items={TABS} defaultValue="all" />,
  filters: (
    <>
      <Input
        size="sm"
        type="search"
        className="w-search-field"
        aria-label="Rechnungen durchsuchen"
        placeholder="Rechnungen durchsuchen"
      />
      <Button variant="secondary" size="sm">
        Filter
      </Button>
    </>
  ),
};

function Full() {
  const [selected, setSelected] = useState<string[]>([]);
  return (
    <ListPage
      header={header}
      {...(selected.length > 0 ? { bulk: <span>{selected.length} ausgewählt</span> } : toolbar)}
      table={
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={ROWS}
          getRowId={getId}
          selection={{
            mode: 'multiple',
            selectedIds: selected,
            onChange: setSelected,
            rowLabel: (row) => row.number,
          }}
        />
      }
    />
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Vollständige Seite (Zeile wählen: Sammelleiste ersetzt Tabs und Filter)">
        <Full />
      </GallerySection>
      <GallerySection title="Lädt">
        <ListPage
          header={header}
          {...toolbar}
          table={
            <div aria-busy="true" className="flex flex-col gap-3">
              <SkeletonStatus>Rechnungen werden geladen</SkeletonStatus>
              <Skeleton shape="block" />
              <Skeleton shape="block" />
            </div>
          }
        />
      </GallerySection>
      <GallerySection title="Fehler">
        <ListPage
          header={header}
          table={<ErrorBanner title="Rechnungen konnten nicht geladen werden." />}
        />
      </GallerySection>
      <GallerySection title="Leer">
        <ListPage
          header={header}
          table={
            <EmptyState title="Noch keine Rechnungen" description="Schreib die erste Rechnung." />
          }
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'ListPage',
  summary: 'Seitentyp Liste: Kopf · Tabs/Filter bzw. Sammelleiste · Tabelle',
  Gallery,
});
