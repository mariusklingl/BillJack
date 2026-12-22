import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { FormField } from '../FormField/index.ts';
import { MoneyInput } from './MoneyInput.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Werte und Format">
        <GalleryRow label="Leer (Platzhalter 0,00)">
          <GallerySlot>
            <MoneyInput aria-label="Betrag in Euro" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gefüllt (Tausenderpunkt, zwei Nachkommastellen)">
          <GallerySlot>
            <MoneyInput aria-label="Betrag in Euro" value={207000} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Betont (Gesamtbetrag)">
          <GallerySlot>
            <MoneyInput aria-label="Gesamtbetrag in Euro" value={207000} emphasis="strong" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Negativ – nur mit allowNegative, echtes Minus, nicht rot">
          <GallerySlot>
            <MoneyInput aria-label="Korrektur in Euro" value={-3031} allowNegative />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fremdwährung (Code als Anhang)">
          <GallerySlot>
            <FormField label="Betrag in USD" hint="entspricht 10,40 € laut Kontoauszug">
              <MoneyInput value={1125} currency="USD" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Zustände">
        <GalleryRow label="Hover">
          <GallerySlot>
            <MoneyInput aria-label="Betrag" value={3990} {...forced('hover')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus (Rohwert beim Tippen)">
          <GallerySlot>
            <MoneyInput aria-label="Betrag" value={3990} {...forced('focus')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler (zeigt das Format)">
          <GallerySlot>
            <FormField label="Betrag" error="Gib einen Betrag wie 39,99 ein.">
              <MoneyInput />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert">
          <GallerySlot>
            <MoneyInput aria-label="Betrag" value={3990} disabled />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nur lesen">
          <GallerySlot>
            <MoneyInput aria-label="Betrag" value={3990} readOnly />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Klein (sm, 32) – Positionszeile im Rechnungseditor">
        <GalleryRow label="Einzelpreis Position 1 · 2">
          <div className="flex gap-2">
            <GallerySlot>
              <MoneyInput aria-label="Einzelpreis Position 1 in Euro" size="sm" value={9500} />
            </GallerySlot>
            <GallerySlot>
              <MoneyInput aria-label="Einzelpreis Position 2 in Euro" size="sm" value={2990} />
            </GallerySlot>
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'MoneyInput',
  summary:
    'Betrag in Cent · deutsches Format · rechtsbündig · Währung als Anhang · negativ nur mit allowNegative · Zustände · md/sm',
  Gallery,
});
