import { useState } from 'react';
import { EmptyState } from '../../patterns/EmptyState/index.ts';
import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { DataTable, type DataTableColumn } from '../../patterns/DataTable/index.ts';
import { PageHeader } from '../../patterns/PageHeader/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Tabs } from '../../primitives/Tabs/index.ts';
import { ErrorBanner, LoadingBody, SampleCard } from '../_gallery-parts/parts.tsx';
import { WorkbenchPage } from './WorkbenchPage.tsx';

type Row = { id: string; partner: string };
const ROWS: readonly Row[] = [
  { id: 'a', partner: 'Musterfirma GmbH' },
  { id: 'b', partner: 'Beispiel AG' },
  { id: 'c', partner: 'Demo Studio' },
];
const COLUMNS: readonly DataTableColumn<Row>[] = [
  { key: 'partner', header: 'Partner', cell: (row) => row.partner },
];
const getId = (row: Row) => row.id;
const header = <PageHeader variant="workbench" title="Zuordnen" subtitle="Bankbewegungen Juni" />;
const filters = (
  <Tabs
    aria-label="Warteschlange"
    defaultValue="open"
    items={[
      { value: 'open', label: 'Offen', count: 3 },
      { value: 'done', label: 'Erledigt', count: 6 },
    ]}
  />
);

function Full() {
  const [current, setCurrent] = useState(['a']);
  return (
    <WorkbenchPage
      header={header}
      filters={filters}
      queue={
        <DataTable
          label="Warteschlange"
          density="compact"
          columns={COLUMNS}
          data={ROWS}
          getRowId={getId}
          selection={{ mode: 'single', selectedIds: current, onChange: setCurrent }}
        />
      }
      panel={
        <SampleCard title="Vorschlag">
          <Button>Zuordnen</Button>
        </SampleCard>
      }
      narrowHint={
        <p className="text-meta m-0 text-muted">Mehr Möglichkeiten am größeren Bildschirm.</p>
      }
    />
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Vollständige Seite">
        <Full />
      </GallerySection>
      <GallerySection title="Lädt">
        <WorkbenchPage
          header={header}
          queue={<LoadingBody what="Warteschlange" />}
          panel={<LoadingBody what="Vorschlag" />}
        />
      </GallerySection>
      <GallerySection title="Fehler">
        <WorkbenchPage
          header={header}
          queue={<ErrorBanner title="Die Warteschlange konnte nicht geladen werden." />}
          panel={null}
        />
      </GallerySection>
      <GallerySection title="Leer (alles erledigt)">
        <WorkbenchPage
          header={header}
          queue={
            <EmptyState
              kind="done"
              title="Alles erledigt"
              description="Es gibt nichts mehr zuzuordnen."
            />
          }
          panel={null}
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'WorkbenchPage',
  summary:
    'Seitentyp Arbeitsplatz: Warteschlange links, Bearbeitung rechts (sticky) · unter 768 px ohne Panel',
  Gallery,
});
