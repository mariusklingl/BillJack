import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { FormField } from '../FormField/index.ts';
import { calendarSurface, DateCalendar } from './DateCalendar.tsx';
import { DateInput } from './DateInput.tsx';
import { defaultDatePresets, defaultRangePresets } from './presets.ts';

// Fixed "today" so that the pictures do not change from day to day.
const TODAY = '2027-06-14';
const noop = () => {};

function Gallery() {
  return (
    <>
      <GallerySection title="Feld – Zustände (md, 36)">
        <GalleryRow label="Leer (Format als Platzhalter)">
          <GallerySlot>
            <DateInput today={TODAY} aria-label="Datum" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gefüllt">
          <GallerySlot>
            <DateInput today={TODAY} value="2027-06-14" aria-label="Datum" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus">
          <GallerySlot>
            <DateInput today={TODAY} value="2027-06-14" aria-label="Datum" {...forced('focus')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler">
          <GallerySlot>
            <FormField
              label="Rechnungsdatum"
              error="Den 31.06. gibt es nicht. Gib ein Datum wie 30.06.2027 ein."
            >
              <DateInput today={TODAY} value="2027-06-14" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert">
          <GallerySlot>
            <DateInput today={TODAY} value="2027-06-14" disabled aria-label="Datum" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nur lesen (festgeschrieben, ohne Knopf)">
          <GallerySlot>
            <DateInput today={TODAY} value="2027-06-14" readOnly aria-label="Datum" />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Klein (sm, 32)">
        <GalleryRow label="Gefüllt">
          <GallerySlot>
            <DateInput today={TODAY} value="2027-06-14" size="sm" aria-label="Datum" />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Bereich – zwei Felder, ein Kalender">
        <GalleryRow label="Leistungszeitraum">
          <GallerySlot wide>
            <FormField label="Leistungszeitraum">
              <DateInput
                mode="range"
                today={TODAY}
                value={{ from: '2027-06-01', to: '2027-06-30' }}
              />
            </FormField>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Kalender geöffnen (statisch gezeigt, sonst über dem Inhalt in z-popover)">
        <GalleryRow label="Einzeldatum · gewählt 12. · heute 14. (Ring) · hover 18. · Tastaturfokus 21. · Kurzwahl">
          <div className={calendarSurface}>
            <DateCalendar
              mode="single"
              today={TODAY}
              value="2027-06-12"
              presets={defaultDatePresets(TODAY)}
              onPreset={noop}
              onDayClick={noop}
              forcedDays={{ hover: '2027-06-18', focus: '2027-06-21' }}
            />
          </div>
        </GalleryRow>
        <GalleryRow label="Bereich · 01.–30.06. · heute im Bereich · Tage vor dem Beginn deaktiviert">
          <div className={calendarSurface}>
            <DateCalendar
              mode="range"
              today={TODAY}
              min="2027-06-01"
              value={{ from: '2027-06-01', to: '2027-06-30' }}
              presets={defaultRangePresets(TODAY)}
              onPreset={noop}
              onDayClick={noop}
            />
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'DateInput',
  summary:
    'Feld: leer · gefüllt · Fokus · Fehler · gesperrt · nur lesen · sm · Bereich · Kalender mit Kurzwahl',
  Gallery,
});
