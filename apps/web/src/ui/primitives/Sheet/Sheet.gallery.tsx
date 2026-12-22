import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { KeyValueList } from '../../patterns/KeyValueList/index.ts';
import { SuggestionCard } from '../../patterns/SuggestionCard/index.ts';
import { Timeline } from '../../patterns/Timeline/index.ts';
import { Badge } from '../Badge/index.ts';
import { Banner } from '../Banner/index.ts';
import { Button } from '../Button/index.ts';
import { FormField } from '../FormField/index.ts';
import { Input } from '../Input/index.ts';
import { Skeleton } from '../Skeleton/index.ts';
import { SheetPanel, SheetSection } from './Sheet.tsx';

const noop = () => {};

// THEME-GAP: the design shows the sheet 720 high; the scale has `h-content-text` (720) only as a
// named size of another purpose. It is borrowed here for the static picture.
const FRAME =
  'h-content-text w-sheet max-w-full overflow-hidden rounded-panel border-hairline border-line';

function Gallery() {
  return (
    <>
      <GallerySection title="Detail – Bewegung ansehen und zuordnen">
        <GalleryRow label="Bäckerei Sonnenkorn">
          <SheetPanel
            className={FRAME}
            title="Bäckerei Sonnenkorn"
            status={<Badge tone="warning">Offen</Badge>}
            meta="Bewegung vom 11.06.2027 · Geschäftskonto"
            onClose={noop}
            footerStart={<Button variant="quiet">Ignorieren</Button>}
            footer={
              <>
                <Button variant="secondary">Anderes zuordnen</Button>
                <Button variant="primary">Zuordnen</Button>
              </>
            }
          >
            <SheetSection label="Vorschlag">
              <SuggestionCard
                variant="compact"
                suggestion={{
                  kind: 'match',
                  confidence: 'certain',
                  source: 'rule',
                  subject: { title: 'Rechnung RE-2044', detail: 'fällig 21.06.2027', amount: 3999 },
                  reason: 'Gleicher Betrag, RE-2044 im Verwendungszweck.',
                }}
                onAccept={noop}
                onReject={noop}
              />
            </SheetSection>
            <SheetSection label="Angaben">
              <KeyValueList
                density="compact"
                aria-label="Angaben"
                items={[
                  { label: 'Datum', value: '11.06.2027' },
                  { label: 'Partner', value: 'Bäckerei Sonnenkorn' },
                  { label: 'Verwendungszweck', value: '„RE 2044 Wartung Hosting“' },
                  { label: 'Art', value: 'Überweisung' },
                ]}
              />
            </SheetSection>
            <SheetSection label="Verlauf" action={<Button variant="link">Ganzes Protokoll</Button>}>
              <Timeline
                density="compact"
                today="2027-06-14"
                aria-label="Verlauf"
                items={[
                  {
                    id: '1',
                    kind: 'imported',
                    title: 'Importiert',
                    actor: { type: 'system' },
                    at: '2027-06-11T08:00',
                  },
                  {
                    id: '2',
                    kind: 'suggestion',
                    title: 'Vorschlag erstellt',
                    actor: { type: 'rule', label: 'RE-Nummer im Zweck' },
                    at: '2027-06-11T08:01',
                  },
                ]}
              />
            </SheetSection>
          </SheetPanel>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Bearbeiten">
        <GalleryRow label="Kontakt bearbeiten">
          <SheetPanel
            className={FRAME}
            title="Kontakt bearbeiten"
            onClose={noop}
            footer={
              <>
                <Button variant="quiet">Abbrechen</Button>
                <Button variant="primary">Speichern</Button>
              </>
            }
          >
            <SheetSection label="Stammdaten">
              <div className="flex flex-col gap-4">
                <FormField label="Firma">
                  <Input defaultValue="Bäckerei Sonnenkorn" />
                </FormField>
                <FormField label="Ansprechpartner">
                  <Input defaultValue="Tobias Lenz" />
                </FormField>
                <FormField label="E-Mail" hint="Hierhin gehen Rechnungen.">
                  <Input defaultValue="rechnung@sonnenkorn.example" />
                </FormField>
              </div>
            </SheetSection>
          </SheetPanel>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Lädt und Fehler">
        <GalleryRow label="Lädt">
          <SheetPanel className={FRAME} title="Bäckerei Sonnenkorn" onClose={noop}>
            <div aria-busy="true" className="flex flex-col gap-2">
              <Skeleton width="40%" />
              <Skeleton width="90%" />
              <Skeleton width="70%" />
              <Skeleton shape="block" />
            </div>
          </SheetPanel>
        </GalleryRow>
        <GalleryRow label="Fehler">
          <SheetPanel className={FRAME} title="Bäckerei Sonnenkorn" onClose={noop}>
            <Banner
              tone="critical"
              variant="inline"
              title="Die Bewegung konnte nicht geladen werden. Prüfe die Verbindung und öffne sie erneut – deine Daten sind sicher."
            />
          </SheetPanel>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Sheet',
  summary: 'Detail mit Vorschlag, Angaben, Verlauf · Bearbeiten · lädt · Fehler',
  Gallery,
});
