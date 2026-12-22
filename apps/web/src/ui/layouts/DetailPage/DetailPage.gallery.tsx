import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { EmptyState } from '../../patterns/EmptyState/index.ts';
import { Banner } from '../../primitives/Banner/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import {
  ErrorBanner,
  LoadingBody,
  SampleCard,
  SampleHeader,
  SheetPlaceholder,
} from '../_gallery-parts/parts.tsx';
import { DetailPage } from './DetailPage.tsx';

const header = <SampleHeader title="RE-2044" action={<Button>Senden</Button>} />;
const secondary = (
  <>
    <SampleCard title="Fakten">Kunde: Musterfirma GmbH · Fällig am 14.07.</SampleCard>
    <SampleCard title="Zahlung">Noch nicht bezahlt.</SampleCard>
    <SampleCard title="Verlauf">Entwurf angelegt · Festgeschrieben.</SampleCard>
  </>
);

function Gallery() {
  return (
    <>
      <GallerySection title="Vollständige Seite mit Banner">
        <DetailPage
          header={header}
          banner={
            <Banner
              tone="locked"
              title="Festgeschrieben. Änderungen nur per Korrektur oder Storno."
            />
          }
          primary={<SheetPlaceholder label="Rechnung RE-2044" />}
          secondary={secondary}
        />
      </GallerySection>
      <GallerySection title="Lädt">
        <DetailPage
          header={header}
          primary={<LoadingBody what="Rechnung" />}
          secondary={<LoadingBody what="Details" />}
        />
      </GallerySection>
      <GallerySection title="Fehler">
        <DetailPage
          header={header}
          banner={<ErrorBanner title="Die Rechnung konnte nicht geladen werden." />}
          primary={<SheetPlaceholder label="Nicht geladen" />}
          secondary={null}
        />
      </GallerySection>
      <GallerySection title="Leer (Objekt nicht gefunden)">
        <DetailPage
          header={<SampleHeader title="Rechnung" />}
          primary={
            <EmptyState
              title="Rechnung nicht gefunden"
              description="Sie existiert nicht oder wurde nie angelegt."
            />
          }
          secondary={null}
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'DetailPage',
  summary:
    'Seitentyp Detail: Dokument links, Fakten rechts (sticky) · bricht unter 932 px um (der Viewer ist Platzhalter)',
  Gallery,
});
