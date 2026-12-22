import { FilePlus2, FileText, Home, Moon } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { Kbd } from '../../primitives/Kbd/index.ts';

// The palette itself floats in a layer; here its inside is drawn in a frame (cmdk renders the list
// without the dialog). Rows are the same markup as `CommandItem`, with the selected state forced.
const row = 'flex h-10 items-center gap-3 rounded-control px-3 text-default';

function Gallery() {
  return (
    <GallerySection title="Fläche">
      <GalleryRow label="Eingabe leer · Gruppen und Kürzel">
        <div className="w-palette max-w-full overflow-hidden rounded-panel border-hairline border-line bg-surface-raised text-body shadow-popover">
          <div className="flex h-12 items-center gap-2.5 border-b-hairline border-line px-4 text-hint">
            Was möchtest du tun?
          </div>
          <div className="p-2">
            <div>
              <p className="text-caps m-0 px-3 pt-2 pb-1 text-hint">Aktionen</p>
              <div className={`${row} bg-surface-selected`}>
                <Icon icon={FilePlus2} className="text-muted" />
                <span className="flex-1">Rechnung anlegen</span>
                <Kbd>N</Kbd>
              </div>
              <div className={row}>
                <Icon icon={Moon} className="text-muted" />
                <span className="flex-1">Dunkles Design umschalten</span>
              </div>
              <p className="text-caps m-0 px-3 pt-2 pb-1 text-hint">Springe zu</p>
              <div className={row}>
                <Icon icon={Home} className="text-muted" />
                <span className="flex-1">Startseite</span>
              </div>
              <div className={row}>
                <Icon icon={FileText} className="text-muted" />
                <span className="flex-1">Rechnungen</span>
              </div>
            </div>
          </div>
          <div className="text-meta border-t-hairline border-line px-4 py-2 text-hint">
            ↑↓ wählen · ↵ ausführen · Esc schließen
          </div>
        </div>
      </GalleryRow>
      <GalleryRow label="Treffer der Suche · Titel, ruhiger Zusatz">
        <div className="w-palette max-w-full overflow-hidden rounded-panel border-hairline border-line bg-surface-raised text-body shadow-popover">
          <div className="flex h-12 items-center border-b-hairline border-line px-4">Sonnen</div>
          <div className="p-2">
            <p className="text-caps m-0 px-3 pt-2 pb-1 text-hint">Kontakte</p>
            <div className={`${row} bg-surface-selected`}>
              <Icon icon={FileText} className="text-muted" />
              <span className="min-w-0 flex-1 truncate">
                <strong className="font-semibold">Sonnen</strong>hof GmbH
              </span>
              <span className="text-meta text-muted">K-1001 · Kiel</span>
            </div>
          </div>
        </div>
      </GalleryRow>
      <GalleryRow label="nichts gefunden">
        <div className="w-palette max-w-full overflow-hidden rounded-panel border-hairline border-line bg-surface-raised text-body shadow-popover">
          <div className="flex h-12 items-center border-b-hairline border-line px-4">zzz</div>
          <p className="m-0 px-3 py-6 text-center text-muted">Nichts gefunden.</p>
        </div>
      </GalleryRow>
    </GallerySection>
  );
}

export const gallery = defineGallery({
  name: 'CommandPalette',
  summary:
    'Befehlspalette (⌘K): Eingabe, Gruppen, Zeilen mit Treffer fett und Kürzel, nichts gefunden',
  Gallery,
});
