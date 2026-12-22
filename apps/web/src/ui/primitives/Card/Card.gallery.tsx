import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Button } from '../Button/index.ts';
import { Card } from './Card.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="variant panel (Standard)">
        <GalleryRow label="Titel · Meta · Abschnitte · Fuß">
          <GallerySlot wide>
            <Card
              title="Bäckerei Sonnenkorn"
              meta="Kundennr. 1004"
              footer={<Button variant="secondary">Bearbeiten</Button>}
            >
              <Card.Section label="Verwendungszweck">
                <p className="m-0">Rechnung RE-2044 · Website-Pflege Juni 2027</p>
              </Card.Section>
              <Card.Section label="Weitere Kandidaten">
                <p className="m-0 text-muted">Keine weiteren Treffer.</p>
              </Card.Section>
            </Card>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="size sm (schmale Spalte)">
        <GalleryRow label="sm">
          <GallerySlot>
            <Card size="sm" title="Fakten" meta="3">
              <p className="m-0 px-4 pb-4 pt-3 text-muted">Steht in schmalen Spalten.</p>
            </Card>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="variant section (ohne Rahmen)">
        <GalleryRow label="section">
          <GallerySlot wide>
            <Card variant="section" title="Offene Arbeit" meta="14.06.2027">
              <p className="m-0 pt-3">8 Belege warten auf dich.</p>
            </Card>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Card',
  summary: 'panel und section · md/sm · Titel, Meta, Abschnitte mit Label, Fuß',
  Gallery,
});
