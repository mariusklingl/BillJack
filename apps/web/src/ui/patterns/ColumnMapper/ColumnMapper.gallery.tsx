import { useState } from 'react';
import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { ColumnMapper, type ColumnMapperField, type ColumnMapperValue } from './ColumnMapper.tsx';

// Invented file: a bank export and a contact list – the block knows neither.
const BANK_COLUMNS = ['Buchungstag', 'Valuta', 'Empfänger', 'Verwendungszweck', 'Info', 'Betrag'];
const BANK_SAMPLES = [
  ['03.03.2027', '03.03.2027', 'Bäckerei Sonnenkorn', 'RE-2044', 'Wartung März', '1.234,50'],
  ['05.03.2027', '06.03.2027', 'Cloudhost AG', 'Rechnung 88213', '', '-10,71'],
];
const BANK_FIELDS: ColumnMapperField[] = [
  { key: 'date', label: 'Buchungstag', required: true },
  { key: 'amount', label: 'Betrag', required: true },
  { key: 'name', label: 'Gegenpartei' },
  { key: 'text', label: 'Verwendungszweck', multiple: true },
];

const CONTACT_COLUMNS = ['Firma', 'Vorname', 'Nachname', 'E-Mail', ''];
const CONTACT_FIELDS: ColumnMapperField[] = [
  { key: 'name', label: 'Name', required: true },
  { key: 'email', label: 'E-Mail' },
];

function Live({
  initial,
  errors,
  disabled,
}: {
  initial: ColumnMapperValue;
  errors?: Record<string, string>;
  disabled?: boolean;
}) {
  const [value, setValue] = useState<ColumnMapperValue>(initial);
  return (
    <ColumnMapper
      aria-label="Spalten zuordnen"
      columns={BANK_COLUMNS}
      fields={BANK_FIELDS}
      samples={BANK_SAMPLES}
      value={value}
      onChange={setValue}
      {...(errors ? { errors } : {})}
      {...(disabled ? { disabled } : {})}
    />
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Zuordnung mit Beispielwerten">
        <GalleryRow label="Vorschlag übernommen · mehrere Spalten für einen Text">
          <GallerySlot wide>
            <Live initial={{ date: [0], amount: [5], name: [2], text: [3, 4] }} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Pflichtfeld fehlt · Fehler am Feld">
          <GallerySlot wide>
            <Live
              initial={{ date: [0], amount: [], name: [], text: [] }}
              errors={{ amount: 'Wähle die Spalte mit dem Betrag.' }}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gesperrt">
          <GallerySlot wide>
            <Live initial={{ date: [0], amount: [5], name: [2], text: [3] }} disabled />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Ohne Beispielzeilen · Spalte ohne Namen">
        <GalleryRow label="Kontaktliste">
          <GallerySlot wide>
            <ColumnMapper
              aria-label="Kontakte zuordnen"
              columns={CONTACT_COLUMNS}
              fields={CONTACT_FIELDS}
              value={{ name: [0], email: [] }}
              onChange={() => undefined}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'ColumnMapper',
  summary: 'Spalten ↔ Zielfelder · Pflicht · Beispielwerte · mehrere Spalten · Fehler · gesperrt',
  Gallery,
});
