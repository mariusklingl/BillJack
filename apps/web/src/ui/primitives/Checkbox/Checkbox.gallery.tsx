import {
  defineGallery,
  forced,
  GalleryColumn,
  GalleryMatrix,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { FormField } from '../FormField/index.ts';
import { FormFieldGroup } from '../FormField/index.ts';
import { Checkbox } from './Checkbox.tsx';

const STATES = ['nicht gesetzt', 'gesetzt', 'unbestimmt'] as const;
const ROWS = ['normal', 'hover', 'Fokus', 'Fehler', 'deaktiviert'] as const;

function Gallery() {
  return (
    <>
      <GallerySection title="Zustands-Matrix (ohne Text, aria-label)">
        <GalleryMatrix
          rows={ROWS}
          states={STATES}
          render={(row, state) => {
            const checked =
              state === 'nicht gesetzt' ? false : state === 'gesetzt' ? true : 'indeterminate';
            return (
              <Checkbox
                aria-label={`${row}, ${state}`}
                checked={checked}
                onCheckedChange={() => undefined}
                invalid={row === 'Fehler'}
                disabled={row === 'deaktiviert'}
                {...(row === 'hover' ? forced('hover') : row === 'Fokus' ? forced('focus') : {})}
              />
            );
          }}
        />
      </GallerySection>

      <GallerySection title="Mit Label und Beschreibung">
        <GalleryRow label="Label und Beschreibung">
          <Checkbox
            defaultChecked
            label="Rechnung per E-Mail senden"
            description="Der Kontakt bekommt die PDF-Rechnung als Anhang."
          />
        </GalleryRow>
        <GalleryRow label="Nur Label">
          <Checkbox label="Rechnung per E-Mail senden" />
        </GalleryRow>
        <GalleryRow label="Deaktiviert mit Grund">
          <Checkbox
            disabled
            label="Rechnung per E-Mail senden"
            description="Erst möglich, wenn ein E-Mail-Konto eingerichtet ist."
          />
        </GalleryRow>
        <GalleryRow label="Fehler (Pflicht-Bestätigung)">
          <GallerySlot>
            <FormField label="Prüfung" error="Bestätige die Prüfung, bevor du festschreibst.">
              <Checkbox label="Ich habe Betrag und Empfänger geprüft" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Gruppe (in FormFieldGroup)">
        <GalleryRow label="Untereinander · Abstand space-3">
          <GallerySlot>
            <FormFieldGroup label="Export enthält">
              <GalleryColumn>
                <Checkbox defaultChecked label="Rechnungen" />
                <Checkbox defaultChecked label="Belege" />
                <Checkbox label="Kontoauszüge" />
              </GalleryColumn>
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nebeneinander · space-5">
          <div className="flex gap-5">
            <Checkbox defaultChecked label="Rechnungen" />
            <Checkbox label="Belege" />
            <Checkbox label="Kontoauszüge" />
          </div>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="In der Tabelle (Spalte mit Auswahl)">
        <GalleryRow label="Kopf unbestimmt · eine Zeile gewählt">
          <div className="flex flex-col gap-2">
            <Checkbox
              aria-label="Alle auswählen"
              checked="indeterminate"
              onCheckedChange={() => undefined}
            />
            <Checkbox aria-label="RE-2046 auswählen" defaultChecked />
            <Checkbox aria-label="RE-2045 auswählen" />
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Checkbox',
  summary:
    'eigene Zeichnung über echtem input · nicht gesetzt, gesetzt, unbestimmt · hover, Fokus, deaktiviert, Fehler · mit Beschreibung · in der Tabelle',
  Gallery,
});
