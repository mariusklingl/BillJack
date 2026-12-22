import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import type { Suggestion } from './suggestion.ts';
import { SuggestionCard } from './SuggestionCard.tsx';

const noop = () => {};

const MATCH: Suggestion = {
  kind: 'match',
  confidence: 'certain',
  source: 'rule',
  subject: {
    title: 'Rechnung RE-2044',
    detail: 'Bäckerei Sonnenkorn · offen, fällig 21.06.2027',
    amount: 3999,
  },
  reason: 'Gleicher Betrag, RE-2044 im Verwendungszweck, Absender passt zum Kunden.',
  consequence: 'Danach gilt RE-2044 als bezahlt am 11.06.2027.',
};
const CATEGORY: Suggestion = {
  kind: 'category',
  confidence: 'likely',
  source: 'rule',
  subject: {
    title: 'Hosting & Server',
    detail: 'Betriebsausgabe · EÜR-Zeile „Übrige Betriebsausgaben“',
  },
  reason: 'Die letzten 5 Lastschriften der Cloudhost AG lagen in dieser Kategorie.',
  consequence: 'Danach zählt der Beleg mit 30,31 € zu den Ausgaben 2027.',
};
const CONTACT: Suggestion = {
  kind: 'contact',
  confidence: 'certain',
  source: 'ai',
  subject: {
    title: 'Pixelsoft Inc.',
    detail: 'Lieferant · Software-Abo · Kartenzahlung',
    amount: 1190,
    currency: 'USD',
    amountSecondary: 1040,
  },
  reason: 'Firmenname und Betrag im Beleg passen zur Kartenzahlung vom 09.06.',
  consequence: 'Danach ist der Beleg dem Kontakt Pixelsoft Inc. zugeordnet.',
};
const TEXT: Suggestion = {
  kind: 'text',
  confidence: 'likely',
  source: 'ai',
  subject: { title: 'Wartung & Hosting Basic, Juni 2027' },
  reason: 'Der Text folgt der letzten Rechnung dieses Abos.',
  consequence: 'Der Betreff der Rechnung wird ersetzt.',
};

function Gallery() {
  return (
    <>
      <GallerySection title="kind match – Zuordnung (Dokument + Betrag)">
        <GalleryRow label="offen">
          <GallerySlot wide>
            <SuggestionCard suggestion={MATCH} onAccept={noop} onReject={noop} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Weitere Arten">
        <GalleryRow label="category – Kategorie">
          <GallerySlot wide>
            <SuggestionCard suggestion={CATEGORY} onAccept={noop} onReject={noop} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="contact – Quelle KI, Fremdwährung">
          <GallerySlot wide>
            <SuggestionCard suggestion={CONTACT} onAccept={noop} onReject={noop} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="text – Betreff">
          <GallerySlot wide>
            <SuggestionCard suggestion={TEXT} onAccept={noop} onReject={noop} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Zustände">
        <GalleryRow label="lädt (Annehmen gesendet)">
          <GallerySlot wide>
            <SuggestionCard suggestion={MATCH} state="accepting" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="angenommen">
          <GallerySlot wide>
            <SuggestionCard
              suggestion={MATCH}
              state="accepted"
              doneText="RE-2044 ist bezahlt am 11.06.2027."
              onUndo={noop}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="variant compact – eine Zeile (Liste mehrerer Kandidaten)">
        <GalleryRow label="gewählte Zeile primär · zweite sekundär">
          <GallerySlot wide>
            <div className="flex flex-col gap-2">
              <SuggestionCard
                variant="compact"
                suggestion={MATCH}
                onAccept={noop}
                onReject={noop}
              />
              <SuggestionCard
                variant="compact"
                active={false}
                suggestion={{
                  ...MATCH,
                  confidence: 'likely',
                  subject: {
                    title: 'Rechnung RE-2047',
                    detail: 'Bäckerei Sonnenkorn · Rest offen',
                    amount: 4008,
                  },
                }}
                onAccept={noop}
                onReject={noop}
              />
            </div>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="compact angenommen">
          <GallerySlot wide>
            <SuggestionCard
              variant="compact"
              suggestion={MATCH}
              state="accepted"
              doneText="Zugeordnet."
              onUndo={noop}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'SuggestionCard',
  summary: 'match · category · contact · text · lädt · angenommen · compact',
  Gallery,
});
