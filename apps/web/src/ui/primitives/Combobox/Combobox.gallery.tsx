import { Search } from 'lucide-react';
import { useState } from 'react';
import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { FormField } from '../FormField/index.ts';
import { Combobox, type ComboboxOption } from './Combobox.tsx';

const CONTACTS: readonly ComboboxOption[] = [
  { value: 'c1', label: 'Tischlerei Holzwerk GmbH', meta: '1003', group: 'Kunden' },
  { value: 'c2', label: 'Bäckerei Sonnenkorn', meta: '1004', group: 'Kunden' },
  { value: 'c3', label: 'Praxis Dr. Albers', meta: '1005', group: 'Kunden' },
  { value: 'c4', label: 'Druckerei Nordlicht', meta: 'L-12', group: 'Lieferanten' },
];

function Controlled() {
  const [value, setValue] = useState<string | null>('c1');
  return (
    <Combobox
      aria-label="Kontakt"
      options={CONTACTS}
      value={value}
      onValueChange={setValue}
      placeholder="Kontakt suchen oder neu anlegen"
    />
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Feld – Zustände (geschlossen)">
        <GalleryRow label="Leer (Platzhalter)">
          <GallerySlot>
            <Combobox
              aria-label="Kontakt"
              options={CONTACTS}
              placeholder="Kontakt suchen oder neu anlegen"
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gewählt">
          <GallerySlot>
            <Controlled />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Hover">
          <GallerySlot>
            <Combobox
              aria-label="Kontakt"
              options={CONTACTS}
              defaultValue="c1"
              {...forced('hover')}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus">
          <GallerySlot>
            <Combobox
              aria-label="Kontakt"
              options={CONTACTS}
              defaultValue="c1"
              {...forced('focus')}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler">
          <GallerySlot>
            <FormField label="Kontakt" error="Wähle einen Kontakt.">
              <Combobox options={CONTACTS} placeholder="Kontakt suchen oder neu anlegen" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert">
          <GallerySlot>
            <Combobox aria-label="Kontakt" options={CONTACTS} defaultValue="c1" disabled />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Lädt (Spinner)">
          <GallerySlot>
            <Combobox aria-label="Kontakt" options={[]} loading placeholder="Kontakt suchen" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Klein (sm, 32) mit Symbol">
          <GallerySlot>
            <Combobox
              aria-label="Kategorie"
              size="sm"
              icon={Search}
              options={CONTACTS}
              placeholder="Kategorie suchen"
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Combobox',
  summary:
    'Auswahl per Suche · Gruppen · Treffer fett · „Neu anlegen“ · lädt · kein Treffer · die Liste öffnet sich über dem Inhalt (Tests und Beschreibung im README)',
  Gallery,
});
