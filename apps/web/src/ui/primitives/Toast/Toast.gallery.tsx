import { CircleSlash } from 'lucide-react';
import { defineGallery, GalleryColumn, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { ToastView } from './Toast.tsx';

const noop = () => undefined;

function Gallery() {
  return (
    <>
      <GallerySection title="Töne">
        <GalleryRow label="Erfolg · mit Rückgängig und Restzeit">
          <ToastView
            title="RE-2044 zugeordnet."
            description="Noch 7, dann ist der Juni fertig."
            onUndo={noop}
            onClose={noop}
            duration={8000}
          />
        </GalleryRow>
        <GalleryRow label="Hinweis · mit Rückgängig">
          <ToastView tone="info" title="Bewegung ignoriert." onUndo={noop} onClose={noop} />
        </GalleryRow>
        <GalleryRow label="Hinweis · ohne Aktion">
          <ToastView tone="info" title="Kontonummer kopiert." onClose={noop} />
        </GalleryRow>
        <GalleryRow label="Fehler · bleibt, bis geschlossen">
          <ToastView
            tone="critical"
            title="Zuordnung nicht gespeichert."
            description="RE-2044 ist weiter offen."
            action={{ label: 'Erneut versuchen', onClick: noop }}
            onClose={noop}
          />
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Zustände und Stapel">
        <GalleryRow label="Stapel aus zweien – neueste unten, ⌘Z wirkt auf die neueste">
          <GalleryColumn>
            <ToastView
              tone="info"
              title="Bewegung ignoriert."
              onUndo={noop}
              showShortcut={false}
              onClose={noop}
            />
            <ToastView title="RE-2044 zugeordnet." onUndo={noop} onClose={noop} />
          </GalleryColumn>
        </GalleryRow>
        <p className="text-meta text-muted">
          Der Symbolsatz je Aktion (z. B.{' '}
          <CircleSlash aria-hidden="true" className="inline size-icon-sm" /> für „ignoriert“) kommt
          mit den Funktionsmodulen; der Ton „Hinweis“ nutzt bis dahin das Info-Symbol.
        </p>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Toast',
  summary:
    'Erfolg · Hinweis · Fehler · mit Rückgängig (⌘Z) und Restzeit · Stapel (statisch im Fluss; Verhalten in den Tests)',
  Gallery,
});
