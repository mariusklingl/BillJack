import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Amount } from '../../primitives/Amount/index.ts';
import { Badge } from '../../primitives/Badge/index.ts';
import { KeyValueList } from './KeyValueList.tsx';

const FACTS = [
  { label: 'Rechnungsnr.', value: 'RE-2044' },
  { label: 'Kunde', value: 'Bäckerei Sonnenkorn', sub: 'Kundennr. 1001' },
  { label: 'Rechnungsdatum', value: '07.06.2027' },
  { label: 'Leistungszeitraum', value: '01.06.–30.06.2027' },
  { label: 'Fällig', value: '21.06.2027', sub: 'in 7 Tagen' },
  { label: 'Status', value: <Badge tone="warning">Offen</Badge> },
  { label: 'Betrag', value: <Amount value={3999} weight="semibold" /> },
  { label: 'Offen', value: <Amount value={3999} weight="semibold" /> },
];

function Gallery() {
  return (
    <>
      <GallerySection title="layout inline · 1 Spalte – Fakten im Detail">
        <GalleryRow label="Fakten">
          <GallerySlot>
            <KeyValueList items={FACTS} aria-label="Fakten" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit Hinweis unter der Bezeichnung">
          <GallerySlot>
            <KeyValueList
              aria-label="Kontostand"
              items={[
                {
                  label: 'Geschäftskonto',
                  hint: 'Stand: Import vom 11.06.2027',
                  value: <Amount value={684217} />,
                },
                { label: 'Barkasse', value: <Amount value={8500} /> },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Leerer Wert · Entwurf">
          <GallerySlot>
            <KeyValueList
              aria-label="Entwurf"
              items={[
                { label: 'Rechnungsnr.', empty: 'wird beim Festschreiben vergeben' },
                { label: 'Status', value: <Badge>Entwurf</Badge> },
                { label: 'Gesendet', value: null },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Lädt – Werte als Skeleton, Bezeichnungen bleiben">
          <GallerySlot>
            <KeyValueList items={FACTS.slice(0, 4)} loading aria-label="Fakten laden" />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="density compact – Sheet, schmale Spalte">
        <GalleryRow label="Bankbewegung">
          <GallerySlot>
            <KeyValueList
              density="compact"
              aria-label="Bewegung"
              items={[
                { label: 'Datum', value: '11.06.2027' },
                { label: 'Partner', value: 'Bäckerei Sonnenkorn' },
                { label: 'Verwendungszweck', value: '„RE 2044 Wartung Hosting“' },
                { label: 'Art', value: 'Überweisung' },
                { label: 'Betrag', value: <Amount value={3999} sign="always" /> },
                { label: 'Status', value: <Badge tone="warning">Offen</Badge> },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Festgeschriebener Betrag (Schloss) und Fremdwährung">
        <GalleryRow label="Betrag mit Schloss">
          <GallerySlot>
            <KeyValueList
              aria-label="Buchung"
              items={[
                {
                  label: 'Betrag',
                  locked: true,
                  value: <Amount value={-1040} />,
                  sub: '11,90 USD',
                },
                { label: 'Gebucht', locked: true, value: '09.06.2027', sub: 'Software-Abo' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="columns 2 – breite Spalte">
        <GalleryRow label="inline · Rechnungsdaten">
          <GallerySlot wide>
            <KeyValueList
              columns={2}
              aria-label="Rechnungsdaten"
              items={[
                { label: 'Rechnungsnr.', value: 'RE-2044' },
                { label: 'Kundennr.', value: '1001' },
                { label: 'Rechnungsdatum', value: '07.06.2027' },
                { label: 'Leistungszeitraum', value: '01.06.–30.06.2027' },
                { label: 'Zahlungsziel', value: '14 Tage' },
                { label: 'Fällig', value: '21.06.2027' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="stacked · Stammdaten eines Kontakts">
          <GallerySlot wide>
            <KeyValueList
              columns={2}
              layout="stacked"
              aria-label="Stammdaten"
              items={[
                { label: 'Firma', value: 'Bäckerei Sonnenkorn' },
                { label: 'Ansprechpartner', value: 'Tobias Lenz' },
                { label: 'Kundennr.', value: '1001' },
                { label: 'Zahlungsziel', value: '14 Tage' },
                { label: 'Leistung', value: 'Wartung & Hosting Basic · 39,99 € monatlich' },
                { label: 'Rechnungen', value: '6 in 2027' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'KeyValueList',
  summary: 'inline · stacked · 2 Spalten · compact · Hinweis · leer · Schloss · lädt',
  Gallery,
});
