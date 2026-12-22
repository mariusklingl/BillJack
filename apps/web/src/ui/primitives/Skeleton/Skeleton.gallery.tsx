import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Skeleton, SkeletonStatus } from './Skeleton.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Grundformen">
        <GalleryRow label="Zeile (Text 14/20) · Breiten frei">
          <GallerySlot>
            <div aria-busy="true">
              <SkeletonStatus>Rechnungen werden geladen</SkeletonStatus>
              <Skeleton />
              <Skeleton width="80%" />
              <Skeleton width="55%" />
            </div>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="shape block – Diagramm, Bild, Fläche (füllt den Platz)">
          <GallerySlot wide>
            <div className="h-16">
              <Skeleton shape="block" />
            </div>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="shape tile – ganze Kennzahl-Kachel">
          <GallerySlot>
            <Skeleton shape="tile" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Titel (text-section)">
          <GallerySlot>
            <Skeleton shape="title" width="50%" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Kennzahl (text-figure)">
          <GallerySlot>
            <Skeleton shape="figure" width="40%" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Bedienelement (Feld, Button)">
          <GallerySlot>
            <Skeleton shape="control" />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Zusammensetzungen">
        <GalleryRow label="Kennzahl-Kachel (Label · Kennzahl · Zusatz)">
          <GallerySlot>
            <Skeleton.Stat />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Dokument – Papier auf Ablage (Live-Vorschau, Beleg)">
          <GallerySlot wide>
            <Skeleton.Document />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Skeleton',
  summary:
    'Zeile · Titel · Kennzahl · Bedienelement · Fläche · Kachel · Kennzahl- und Dokument-Zusammensetzung (Tabellenzeilen kommen mit DataTable)',
  Gallery,
});
