import { defineGallery, GalleryPanel, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button } from '../Button/index.ts';
import { Kbd, KbdGroup } from './Kbd.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Auf hellem Grund">
        <GalleryRow label="Einzelne Taste">
          <Kbd>N</Kbd>
          <Kbd>S</Kbd>
          <Kbd>↵</Kbd>
          <Kbd>Esc</Kbd>
          <Kbd>?</Kbd>
        </GalleryRow>
        <GalleryRow label="Kombination (eine Marke)">
          <Kbd aria-label="Befehl Eingabe">⌘↵</Kbd>
          <Kbd aria-label="Befehl K">⌘K</Kbd>
          <Kbd aria-label="Umschalt Befehl Z">⇧⌘Z</Kbd>
        </GalleryRow>
        <GalleryRow label="Alternativen / Folge">
          <KbdGroup keys={['J', 'K']} />
          <KbdGroup keys={['G', 'R']} mode="sequence" />
        </GalleryRow>
        <GalleryRow label="Folge – Navigation (G, dann Ziel)">
          <KbdGroup keys={['G', 'R']} mode="sequence" />
          <span className="text-meta text-muted">Rechnungen</span>
          <KbdGroup keys={['G', 'B']} mode="sequence" />
          <span className="text-meta text-muted">Belege</span>
          <KbdGroup keys={['G', 'Z']} mode="sequence" />
          <span className="text-meta text-muted">Zuordnen</span>
        </GalleryRow>
        <GalleryRow label="Neu: E bearbeiten · Z zuordnen">
          <Button shortcut="E">Bearbeiten</Button>
          <Button shortcut="Z">Zuordnen</Button>
        </GalleryRow>
        <GalleryRow label="Auf Papier">
          <GalleryPanel>
            <Kbd>B</Kbd> <Kbd>⌘K</Kbd>
          </GalleryPanel>
        </GalleryRow>
        <GalleryRow label="Deaktiviert">
          <Kbd disabled>I</Kbd>
          <Kbd disabled>⌘↵</Kbd>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Auf der Akzentfläche – im Primärbutton">
        <GalleryRow label="tone on-accent">
          <Button variant="primary" shortcut="⌘↵">
            Festschreiben
          </Button>
          <Button variant="primary" shortcut="↵">
            Zuordnen
          </Button>
          <Button shortcut="I">Kontoauszug importieren</Button>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Kbd',
  summary:
    'einzelne Taste · Kombination · Alternativen · Folge (G-Navigation) · auf Akzent · deaktiviert',
  Gallery,
});
