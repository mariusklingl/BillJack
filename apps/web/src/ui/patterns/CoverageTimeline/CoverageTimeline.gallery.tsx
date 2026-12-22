import { Button } from '../../primitives/Button/index.ts';
import { defineGallery, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { CoverageTimeline, type CoverageSegment } from './index.ts';

// Invented stretches of an invented period.
const SEGMENTS: CoverageSegment[] = [
  { key: 'c1', kind: 'covered', from: '2027-01-01', to: '2027-03-31' },
  { key: 'g1', kind: 'gap', from: '2027-04-01', to: '2027-05-02' },
  { key: 'c2', kind: 'covered', from: '2027-05-03', to: '2027-06-30' },
  { key: 'k1', kind: 'confirmed', from: '2027-07-01', to: '2027-07-31' },
  { key: 'c3', kind: 'covered', from: '2027-08-01', to: '2027-11-20' },
];

function Gallery() {
  return (
    <>
      <GallerySection title="Abgedeckt · Lücke · bestätigt · mit Aktionen · Linie für heute">
        <GallerySlot wide className="w-full">
          <CoverageTimeline
            title="Kontoauszüge 2027"
            meta="Geschäftskonto"
            from="2027-01-01"
            to="2027-12-31"
            today="2027-11-25"
            segments={SEGMENTS}
            renderActions={(segment) =>
              segment.kind === 'gap' ? (
                <Button variant="secondary">Keine Bewegungen</Button>
              ) : segment.kind === 'confirmed' ? (
                <Button variant="secondary">Zurücknehmen</Button>
              ) : null
            }
          />
        </GallerySlot>
      </GallerySection>
      <GallerySection title="Ohne Aktionen">
        <GallerySlot wide className="w-full">
          <CoverageTimeline
            title="Kontoauszüge 2027"
            from="2027-01-01"
            to="2027-12-31"
            segments={SEGMENTS.slice(0, 3)}
          />
        </GallerySlot>
      </GallerySection>
      <GallerySection title="Lädt">
        <CoverageTimeline
          title="Kontoauszüge 2027"
          from="2027-01-01"
          to="2027-12-31"
          segments={[]}
          state="loading"
        />
      </GallerySection>
      <GallerySection title="Leer">
        <CoverageTimeline
          title="Kontoauszüge 2027"
          from="2027-01-01"
          to="2027-12-31"
          segments={[]}
          state="empty"
          emptyText="Noch kein Kontoauszug importiert."
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'CoverageTimeline',
  summary: 'Zeitstrahl abgedeckter Zeiträume · Lücken · bestätigt · Tabelle als Alternative',
  Gallery,
});
