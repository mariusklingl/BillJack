import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Steps, type StepItem } from './Steps.tsx';

const IMPORT_1: StepItem[] = [
  { label: '1 Datei wählen', state: 'current' },
  { label: '2 Vorschau', state: 'todo' },
  { label: '3 Ergebnis', state: 'todo' },
];
const IMPORT_2: StepItem[] = [
  { label: '1 Datei wählen', state: 'done' },
  { label: '2 Vorschau', state: 'current' },
  { label: '3 Ergebnis', state: 'todo' },
];
const IMPORT_3: StepItem[] = [
  { label: '1 Datei wählen', state: 'done', href: '#schritt-1' },
  { label: '2 Vorschau', state: 'done', href: '#schritt-2' },
  { label: '3 Ergebnis', state: 'current' },
];
const SETUP: StepItem[] = [
  { label: '1 Unternehmen', state: 'done' },
  { label: '2 Steuerstatus', state: 'current' },
  { label: '3 Bankkonto', state: 'todo' },
  { label: '4 Briefpapier', state: 'todo' },
];

function Gallery() {
  return (
    <>
      <GallerySection title="Kontoauszug importieren (SCR-41) – drei Stände">
        <GalleryRow label="Schritt 1 aktuell">
          <GallerySlot wide>
            <Steps items={IMPORT_1} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Schritt 2 aktuell, 1 erledigt">
          <GallerySlot wide>
            <Steps items={IMPORT_2} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Schritt 3 aktuell, erledigte als Link zurück">
          <GallerySlot wide>
            <Steps items={IMPORT_3} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Vier Schritte · kompakt bei schmaler Breite">
        <GalleryRow label="Einrichtung">
          <GallerySlot wide>
            <Steps items={SETUP} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="compact (unter 768)">
          <GallerySlot>
            <Steps items={SETUP} compact />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Steps',
  summary: 'erledigt (Link zurück) · aktuell · kommend · vier Schritte · kompakt',
  Gallery,
});
