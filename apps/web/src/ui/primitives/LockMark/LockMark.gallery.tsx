import { Lock } from 'lucide-react';
import { defineGallery, GalleryColumn, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Input } from '../Input/index.ts';
import { TooltipBubble } from '../Tooltip/index.ts';
import { LockMark } from './LockMark.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="variant document – am Dokument (Seitenkopf, Sheet-Kopf)">
        <GalleryRow label="Rechnung festgeschrieben">
          <GalleryColumn>
            <h3 className="text-section">RE-2044 · Bäckerei Sonnenkorn</h3>
            <LockMark variant="document" meta="am 02.06.2027 · ändern nur per Rechnungskorrektur" />
          </GalleryColumn>
        </GalleryRow>
        <GalleryRow label="Beleg fertiggestellt">
          <LockMark variant="document" meta="Cloudhost AG · 30,31 € · am 05.06.2027" />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="variant icon – in der Tabellenzeile">
        <GalleryRow label="Schloss vor der Nummer">
          <span className="text-body-strong inline-flex items-center gap-1.5">
            <LockMark />
            RE-2044
          </span>
          <span className="text-body-strong inline-flex items-center gap-1.5">
            <LockMark />
            RE-2045
          </span>
          <span className="text-body text-muted">Entwurf</span>
        </GalleryRow>
        <GalleryRow label="Zeiger auf dem Schloss → Tooltip (statisch)">
          <LockMark tooltip="Festgeschrieben am 02.06.2027" />
          <TooltipBubble content="Festgeschrieben am 02.06.2027" />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="variant field – am Feld">
        <GalleryRow label="Gesperrtes Feld mit Satz">
          <GalleryColumn className="w-dialog-sm">
            <span className="text-meta-strong">Rechnungsnummer</span>
            <Input
              aria-label="Rechnungsnummer"
              aria-describedby="lm-nr-hint"
              readOnly
              icon={Lock}
              defaultValue="RE-2044"
            />
            <LockMark
              id="lm-nr-hint"
              variant="field"
              label="Vergeben beim Festschreiben – nicht änderbar."
            />
          </GalleryColumn>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="variant period – abgeschlossener Zeitraum">
        <GalleryRow label="Kopf einer Monatsgruppe">
          <LockMark variant="period" label="Mai 2027 abgeschlossen" />
        </GalleryRow>
        <GalleryRow label="Jahr in der EÜR">
          <LockMark variant="period" label="2026 abgeschlossen" />
        </GalleryRow>
        <GalleryRow label="mit Folge (Sheet, Zuordnung)">
          <LockMark
            variant="inline"
            label="Mai 2027 abgeschlossen – Zuordnung lösen ist hier nicht möglich."
          />
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'LockMark',
  summary: 'Dokument · Zeile · Feld · Zeitraum · mit Folge · neutral, nie rot',
  Gallery,
});
