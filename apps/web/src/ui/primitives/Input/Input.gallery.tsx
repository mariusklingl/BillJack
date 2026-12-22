import { Lock, Search } from 'lucide-react';
import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { Kbd } from '../Kbd/index.ts';
import { Input } from './Input.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Zustände (md, 36)">
        <GalleryRow label="Leer (Platzhalter)">
          <GallerySlot>
            <Input aria-label="Betreff" placeholder="z. B. Website-Pflege Juni 2027" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gefüllt">
          <GallerySlot>
            <Input aria-label="Betreff" defaultValue="Rechnung – Website-Pflege Juni 2027" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Hover">
          <GallerySlot>
            <Input aria-label="Datum" defaultValue="14.06.2027" {...forced('hover')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus">
          <GallerySlot>
            <Input aria-label="Datum" defaultValue="14.06.2027" {...forced('focus')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler (aria-invalid)">
          <GallerySlot>
            <Input aria-label="Datum" defaultValue="30.05.2027" invalid />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler + Fokus">
          <GallerySlot>
            <Input aria-label="Datum" defaultValue="30.05.2027" invalid {...forced('focus')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Warnung">
          <GallerySlot>
            <Input aria-label="Belegnummer" defaultValue="88213" warning />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert">
          <GallerySlot>
            <Input aria-label="Rechnungsnummer" defaultValue="RE-2048" disabled />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nur lesen (festgeschrieben)">
          <GallerySlot>
            <Input aria-label="Rechnungsnummer" defaultValue="RE-2044" readOnly icon={Lock} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Symbol vorn, Anhang hinten">
        <GalleryRow label="Symbol + Kürzel">
          <GallerySlot>
            <Input
              type="search"
              aria-label="Suchen"
              placeholder="Rechnung, Beleg oder Kategorie"
              icon={Search}
              addon={<Kbd>S</Kbd>}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Einheit">
          <GallerySlot>
            <Input aria-label="Menge" inputMode="decimal" defaultValue="3" addon="Std." />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Prozent (privater Anteil)">
          <GallerySlot>
            <Input aria-label="Privater Anteil" inputMode="decimal" defaultValue="30" addon="%" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Klein (sm, 32)">
          <GallerySlot>
            <Input
              type="search"
              size="sm"
              aria-label="In Kontakten suchen"
              placeholder="In Kontakten suchen"
              icon={Search}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Mehrzeilig">
        <GalleryRow label="Schlusstext">
          <GallerySlot wide>
            <Input
              multiline
              aria-label="Schlusstext"
              defaultValue="Bitte überweisen Sie den Betrag bis zum 28.06.2027 auf das unten genannte Konto. Vielen Dank für die gute Zusammenarbeit."
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Automatische Höhe · eine Zeile">
          <GallerySlot wide>
            <Input
              multiline="auto"
              aria-label="Beschreibung"
              defaultValue="Website-Pflege Juni 2027"
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Automatische Höhe · wächst mit">
          <GallerySlot wide>
            <Input
              multiline="auto"
              aria-label="Beschreibung"
              defaultValue="Website-Pflege Juni 2027: Sicherheits-Updates für CMS und Erweiterungen, zwei neue Seiten „Team“ und „Ausbildung“ angelegt, Bilder der Startseite ausgetauscht und Ladezeit geprüft."
            />
          </GallerySlot>
          <span className="text-meta text-muted">
            1 bis 10 Zeilen, dann rollt es; kein Ziehgriff
          </span>
        </GalleryRow>
        <GalleryRow label="Mehrzeilig · Fokus">
          <GallerySlot wide>
            <Input
              multiline
              aria-label="Notiz"
              placeholder="Notiz zur Zahlung"
              {...forced('focus')}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Input',
  summary:
    'ein-/mehrzeilig · automatische Höhe · Symbol vorn · Anhang hinten · md/sm · leer, gefüllt, Fokus, Fehler, Warnung, deaktiviert, nur lesen',
  Gallery,
});
