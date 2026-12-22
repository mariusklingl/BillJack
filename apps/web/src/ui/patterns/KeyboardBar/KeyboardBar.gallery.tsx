import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { KeyboardBar, type KeyboardBarItem } from './KeyboardBar.tsx';

const WORKBENCH: KeyboardBarItem[] = [
  { keys: ['J', 'K'], label: 'nächste / vorige' },
  { keys: ['↵'], label: 'Vorschlag annehmen' },
  { keys: ['S'], label: 'suchen' },
  { keys: ['B'], label: 'Beleg hochladen' },
  { keys: ['X'], label: 'ignorieren' },
  { keys: ['⌘K'], label: 'Palette' },
];

function Gallery() {
  return (
    <>
      <GallerySection title="Einträge und Zustände">
        <GalleryRow label="Zuordnung (SCR-42)">
          <GallerySlot wide>
            <KeyboardBar items={WORKBENCH} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Arbeitsliste (SCR-04)">
          <GallerySlot wide>
            <KeyboardBar
              items={[
                { keys: ['J', 'K'], label: 'nächste / vorige' },
                { keys: ['↵'], label: 'Aktion ausführen' },
                { keys: ['O'], label: 'öffnen' },
                { keys: ['B'], label: 'Beleg hochladen' },
                { keys: ['⌘K'], label: 'Palette' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit Folge (nach dem letzten Eintrag)">
          <GallerySlot wide>
            <KeyboardBar
              items={[
                { keys: ['J', 'K'], label: 'nächste / vorige' },
                { keys: ['↵'], label: 'Aktion ausführen' },
                { keys: ['G', 'Z'], sequence: true, label: 'zum Zuordnen' },
                { keys: ['G', 'Ü'], sequence: true, label: 'zur Übersicht' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Eintrag nicht verfügbar">
          <GallerySlot wide>
            <KeyboardBar
              items={[
                { keys: ['J', 'K'], label: 'nächste / vorige' },
                { keys: ['↵'], label: 'Vorschlag annehmen', disabled: true },
                { keys: ['S'], label: 'suchen' },
                { keys: ['B'], label: 'Beleg hochladen' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit „Alle Kürzel“">
          <GallerySlot wide>
            <KeyboardBar items={WORKBENCH.slice(0, 4)} showAll />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Schmal – bricht um">
          <div className="w-dialog-sm">
            <KeyboardBar items={WORKBENCH} />
          </div>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="variant footer – am Fuß eines Dialogs oder Editors">
        <GalleryRow label="Dialog">
          <GallerySlot wide>
            <KeyboardBar
              variant="footer"
              items={[
                { keys: ['↵'], label: 'bestätigen' },
                { keys: ['Esc'], label: 'abbrechen' },
                { keys: ['Tab'], label: 'nächstes Feld' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Editor">
          <GallerySlot wide>
            <KeyboardBar
              variant="footer"
              showAll
              items={[
                { keys: ['⌘↵'], label: 'festschreiben' },
                { keys: ['⌘S'], label: 'Entwurf sichern' },
                { keys: ['⌘P'], label: 'Vorschau als PDF' },
                { keys: ['⇧↵'], label: 'neue Position' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'KeyboardBar',
  summary: 'header · footer · Folge · nicht verfügbar · Alle Kürzel · schmal',
  Gallery,
});
