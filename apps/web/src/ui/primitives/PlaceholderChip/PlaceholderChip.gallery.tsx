import { TriangleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { cn } from '../../lib/cn.ts';
import { listSurface } from '../../lib/listbox.ts';
import { Button } from '../Button/index.ts';
import { Icon } from '../Icon/index.ts';
import { Kbd } from '../Kbd/index.ts';
import { PlaceholderChip } from './PlaceholderChip.tsx';
import { PlaceholderList, type PlaceholderGroup } from './PlaceholderList.tsx';

const GROUPS: readonly PlaceholderGroup[] = [
  {
    label: 'Kunde',
    items: [
      { token: 'kunde.name', label: 'Kunde', description: 'Name des Kunden' },
      {
        token: 'kunde.anrede',
        label: 'Anrede',
        description: 'Begrüßung, z. B. „Guten Tag Herr Lenz“',
      },
      { token: 'kunde.ansprechperson', label: 'Ansprechperson', description: 'z. B. Tobias Lenz' },
    ],
  },
  {
    label: 'Rechnung',
    items: [
      { token: 'rechnung.nummer', label: 'Rechnungsnummer', description: 'z. B. RE-2044' },
      { token: 'rechnung.faellig_am', label: 'Fällig am', description: 'z. B. 28.06.2027' },
      { token: 'rechnung.zeitraum', label: 'Leistungszeitraum', description: 'z. B. Juli 2027' },
    ],
  },
];

function Chip({ token, label }: { token: string; label: string }) {
  return <PlaceholderChip token={token} label={label} />;
}

/** Text of a template in a frame like a multi-line field (the editor itself is not part of the block). */
function TextFrame({ children, warning = false }: { children: ReactNode; warning?: boolean }) {
  return (
    <div
      // THEME-GAP: the design's multi-line field is 78 high (three lines); the scale ends at 64.
      className={cn(
        'min-h-16 rounded-control border-hairline bg-surface-field px-2.5 py-2 text-body whitespace-pre-wrap',
        warning ? 'border-status-warning' : 'border-line-field',
      )}
    >
      {children}
    </div>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Einzeln – Zustände (Chip zeigt den deutschen Namen, gespeichert wird der Schlüssel)">
        <GalleryRow label="Normal">
          <Chip token="kunde.name" label="Kunde" />
          <Chip token="kunde.anrede" label="Anrede" />
          <Chip token="rechnung.nummer" label="Rechnungsnummer" />
          <Chip token="rechnung.faellig_am" label="Fällig am" />
          <Chip token="rechnung.zeitraum" label="Leistungszeitraum" />
        </GalleryRow>
        <GalleryRow label="Markiert (im Editor, wird als Ganzes gelöscht)">
          <PlaceholderChip token="kunde.ansprechperson" label="Ansprechperson" selected />
        </GalleryRow>
        <GalleryRow label="Nicht auflösbar (Warnung) – Chip zeigt den Schlüssel selbst">
          <PlaceholderChip token="kunde.geburtstag" state="unresolved" />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Im Fließtext einer Textvorlage (Dokumente und Mails an Kunden in Sie-Form)">
        <GalleryRow label="Kopftext">
          <GallerySlot wide>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-baseline justify-between">
                <span className="text-meta-strong">Kopftext</span>
                <Button variant="link">
                  Platzhalter einfügen
                  <Kbd>{'{{'}</Kbd>
                </Button>
              </div>
              <TextFrame>
                <Chip token="kunde.anrede" label="Anrede" />, vielen Dank für die Zusammenarbeit.
                Für <Chip token="rechnung.zeitraum" label="Leistungszeitraum" /> berechne ich Ihnen
                folgende Leistungen:
              </TextFrame>
              <p className="text-meta text-muted">
                Vorschau für Bäckerei Sonnenkorn (Anrede „Sie“): „Guten Tag Herr Lenz, … Für Juli
                2027 berechne ich Ihnen …“
              </p>
            </div>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit nicht auflösbarem Platzhalter">
          <GallerySlot wide>
            <div className="flex flex-col gap-1.5">
              <span className="text-meta-strong">Schlusstext</span>
              <TextFrame warning>
                Bitte überweisen Sie <Chip token="rechnung.betrag" label="Betrag" /> bis zum{' '}
                <Chip token="rechnung.faellig_am" label="Fällig am" /> auf das unten genannte Konto.
                Alles Gute zum <PlaceholderChip token="kunde.geburtstag" state="unresolved" />.
              </TextFrame>
              <p className="text-meta flex items-start gap-1.5 text-status-warning">
                <Icon icon={TriangleAlert} size="sm" className="mt-0.5" />
                <span>
                  <span className="font-semibold">Prüfen:</span> „kunde.geburtstag“ gibt es nicht.
                  Wähle einen Platzhalter aus der Liste oder lösche ihn – sonst steht der Text so in
                  der Rechnung.
                </span>
              </p>
            </div>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Im Nummernkreis – Muster aus Text und Platzhaltern">
        <GalleryRow label="Format Rechnungen">
          <GallerySlot wide>
            <div className="flex flex-col gap-1.5">
              <span className="text-meta-strong">Format</span>
              <div className="flex h-control items-center rounded-control border-hairline border-line-field bg-surface-field px-2.5 text-body whitespace-nowrap">
                RE-
                <Chip token="nummernkreis.jahr" label="Jahr" />-
                <Chip token="nummernkreis.nummer" label="Nummer" />
              </div>
              <p className="text-meta text-muted">Nächste Rechnung: RE-2027-2048</p>
            </div>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="In der Auswahlliste – Platzhalter mit Beschreibung (statisch gezeigt)">
        <GalleryRow label="Geöffnet nach „{{“ · Gruppen · erster Eintrag aktiv">
          <div className={cn(listSurface, 'static w-popover')}>
            <PlaceholderList
              groups={GROUPS}
              activeToken="kunde.name"
              onSelect={() => {}}
              idPrefix="gallery-all"
            />
          </div>
        </GalleryRow>
        <GalleryRow label="Gefiltert: „fäl“">
          <div className={cn(listSurface, 'static w-popover')}>
            <PlaceholderList
              groups={GROUPS}
              query="fäl"
              activeToken="rechnung.faellig_am"
              onSelect={() => {}}
              idPrefix="gallery-filtered"
            />
          </div>
        </GalleryRow>
        <GalleryRow label="Kein Treffer">
          <div className={cn(listSurface, 'static w-popover')}>
            <PlaceholderList
              groups={GROUPS}
              query="xyz"
              onSelect={() => {}}
              idPrefix="gallery-none"
            />
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'PlaceholderChip',
  summary:
    'Chip: normal · markiert · unbekannt · im Fließtext · im Nummernkreis · Liste mit Beschreibung',
  Gallery,
});
