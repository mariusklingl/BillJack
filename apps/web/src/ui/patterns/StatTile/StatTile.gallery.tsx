import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { StatTile, StatTileRow } from './StatTile.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Reihe in der Übersicht – erste Kachel groß, Haarlinie statt Karten (lead)">
        <GalleryRow label="Kennzahlen">
          <div className="w-full">
            <StatTileRow aria-label="Kennzahlen">
              <StatTile
                size="lg"
                label="Gewinn"
                value="10.164,60 €"
                sub="Einnahmen minus Ausgaben"
                comparison={{ direction: 'up', text: '18 % mehr als im Vorjahreszeitraum' }}
              />
              <StatTile
                marker="income"
                label="Einnahmen"
                value="12.480,00 €"
                sub="aus bezahlten Rechnungen"
              />
              <StatTile
                marker="expense"
                label="Ausgaben"
                value="2.315,40 €"
                sub="bezahlte Belege"
              />
            </StatTileRow>
          </div>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Größen und Inhalt">
        <GalleryRow label="size lg">
          <GallerySlot>
            <StatTile size="lg" label="Gewinn" value="10.164,60 €" sub="01.01.–14.06.2027" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="size md mit Bezug">
          <GallerySlot>
            <StatTile
              label="Kleinunternehmergrenze"
              value="12.480,00 €"
              of="von 25.000,00 €"
              sub="49,9 % erreicht · Hochrechnung rund 27.000 €"
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="ohne Währung">
          <GallerySlot>
            <StatTile
              label="Offene Arbeit"
              value="8"
              sub="4 Zahlungen ohne Beleg · 2 Belege ohne Zahlung · 2 weitere"
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Vergleich zum Vorjahr – Symbol + Wort, keine Signalfarbe">
        <GalleryRow label="mehr · weniger · gleich">
          <div className="w-full">
            <StatTileRow variant="divided" aria-label="Vergleich">
              <StatTile
                label="Einnahmen"
                value="12.480,00 €"
                sub="aus bezahlten Rechnungen"
                comparison={{ direction: 'up', text: '21 % mehr als im Vorjahreszeitraum' }}
              />
              <StatTile
                label="Ausgaben"
                value="2.315,40 €"
                sub="bezahlte Belege"
                comparison={{ direction: 'down', text: '4 % weniger als im Vorjahreszeitraum' }}
              />
              <StatTile
                label="Entnahmen"
                value="8.200,00 €"
                sub="Privat 2027"
                comparison={{ direction: 'flat', text: 'etwa gleich wie im Vorjahreszeitraum' }}
              />
            </StatTileRow>
          </div>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Als Link (öffnet die gefilterte Liste) – normal · hover · Fokus">
        <GalleryRow label="normal">
          <GallerySlot>
            <StatTile
              href="#"
              label="Ausstehend"
              value="160,08 €"
              sub="3 Rechnungen · 1 überfällig"
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="hover">
          <GallerySlot>
            <StatTile
              href="#"
              label="Ausstehend"
              value="160,08 €"
              sub="3 Rechnungen · 1 überfällig"
              {...forced('hover')}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus">
          <GallerySlot>
            <StatTile
              href="#"
              label="Ausstehend"
              value="160,08 €"
              sub="3 Rechnungen · 1 überfällig"
              {...forced('focus')}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Gleichrangige Kacheln mit Trennlinien (divided) – Kontaktdetail">
        <GalleryRow label="Kontakt">
          <div className="w-full">
            <StatTileRow variant="divided" aria-label="Kontakt">
              <StatTile
                label="Umsatz 2027"
                value="239,94 €"
                sub="6 Rechnungen · Bäckerei Sonnenkorn"
              />
              <StatTile label="Offen" value="40,08 €" sub="RE-2044 · RE-2047 (Rest)" />
              <StatTile label="Zahlt im Schnitt" value="nach 3 Tagen" sub="Zahlungsziel 14 Tage" />
              <StatTile label="Kunde seit" value="2025" sub="Kundennr. 1001" />
            </StatTileRow>
          </div>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Lädt – Skeleton je Kachel, eine Ansage">
        <GalleryRow label="Kennzahlen werden geladen">
          <div className="w-full">
            <StatTileRow loading aria-label="Kennzahlen laden">
              <StatTile label="Gewinn" value="–" />
              <StatTile label="Einnahmen" value="–" />
              <StatTile label="Ausgaben" value="–" />
            </StatTileRow>
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'StatTile',
  summary: 'lead · divided · md/lg · Bezug · Vergleich · Link · lädt',
  Gallery,
});
