import {
  defineGallery,
  forced,
  GalleryMatrix,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { FormFieldGroup } from '../FormField/index.ts';
import { Radio, RadioGroup } from './Radio.tsx';

const ROWS = ['normal', 'hover', 'Fokus', 'Fehler', 'deaktiviert'] as const;

function Gallery() {
  return (
    <>
      <GallerySection title="Zustands-Matrix (ohne Text, aria-label)">
        <GalleryMatrix
          rows={ROWS}
          states={['nicht gewählt', 'gewählt']}
          render={(row, state) => (
            <RadioGroup
              aria-label={`${row}, ${state}`}
              value={state === 'gewählt' ? 'a' : ''}
              invalid={row === 'Fehler'}
              disabled={row === 'deaktiviert'}
            >
              <Radio
                value="a"
                label=""
                aria-label={`${row}, ${state}`}
                {...(row === 'hover' ? forced('hover') : row === 'Fokus' ? forced('focus') : {})}
              />
            </RadioGroup>
          )}
        />
      </GallerySection>

      <GallerySection title="Gruppe mit Label und Beschreibung (fieldset)">
        <GalleryRow label="Untereinander · space-3">
          <GallerySlot>
            <FormFieldGroup label="Versandweg">
              <RadioGroup defaultValue="mail" aria-label="Versandweg">
                <Radio
                  value="mail"
                  label="Per E-Mail"
                  description="PDF als Anhang, du prüfst die Mail vorher."
                />
                <Radio value="post" label="Per Post" />
                <Radio
                  value="portal"
                  label="Im Portal"
                  disabled
                  description="Kein Portal eingerichtet."
                />
              </RadioGroup>
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nebeneinander · space-5">
          <RadioGroup orientation="horizontal" defaultValue="m" aria-label="Intervall">
            <Radio value="m" label="monatlich" />
            <Radio value="q" label="vierteljährlich" />
            <Radio value="j" label="jährlich" />
          </RadioGroup>
        </GalleryRow>
        <GalleryRow label="Fehler (nichts gewählt)">
          <GallerySlot>
            <FormFieldGroup label="Intervall" required error="Wähle ein Intervall.">
              <RadioGroup invalid required aria-label="Intervall">
                <Radio value="m" label="monatlich" />
                <Radio value="j" label="jährlich" />
              </RadioGroup>
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Variante card – Möglichkeiten mit Folgen (Storno oder Korrektur)">
        <GalleryRow label="gewählt · hover · normal">
          <GallerySlot wide>
            <RadioGroup variant="card" defaultValue="fix" aria-label="Art der Korrektur">
              <Radio
                value="fix"
                label="Korrigieren"
                description="Es entsteht die Rechnungskorrektur GU-1003 zu RE-2042; die Rechnung bleibt bestehen."
              />
              <Radio
                value="cancel"
                label="Vollständig stornieren"
                description="Es entsteht die Stornorechnung ST-1001; der Betrag wird gegengebucht."
                {...forced('hover')}
              />
              <Radio
                value="none"
                label="Nichts ändern"
                description="Die Rechnung bleibt, wie sie ist."
              />
            </RadioGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus in einer Karte">
          <GallerySlot wide>
            <RadioGroup variant="card" defaultValue="fix" aria-label="Art der Korrektur">
              <Radio
                value="fix"
                label="Korrigieren"
                description="Die Rechnung bleibt bestehen."
                {...forced('focus')}
              />
            </RadioGroup>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Karten nebeneinander – orientation horizontal">
        <GalleryRow label="Leistungszeitraum eines Abos · 4 Karten">
          <GallerySlot wide>
            <RadioGroup
              variant="card"
              orientation="horizontal"
              defaultValue="month"
              aria-label="Leistungszeitraum"
            >
              <Radio value="month" label="Kalendermonat" description="01.06.2027 – 30.06.2027" />
              <Radio value="cycle" label="Termin zu Termin" description="14.06.2027 – 13.07.2027" />
              <Radio value="prev" label="Vormonat" description="01.05.2027 – 31.05.2027" />
              <Radio
                value="none"
                label="Ohne"
                description="Kein Leistungszeitraum auf der Rechnung"
              />
            </RadioGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Rolle eines Mitglieds · 3 Karten · eine deaktiviert">
          <GallerySlot wide>
            <RadioGroup
              variant="card"
              orientation="horizontal"
              defaultValue="staff"
              aria-label="Rolle"
            >
              <Radio
                value="owner"
                label="Inhaber"
                description="Alles, auch Mitglieder verwalten."
                disabled
              />
              <Radio
                value="staff"
                label="Mitarbeit"
                description="Bearbeiten, nicht festschreiben."
              />
              <Radio value="read" label="Lesen" description="Nur ansehen." />
            </RadioGroup>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Radio',
  summary:
    'eigene Zeichnung über echtem input · gewählt/nicht gewählt · hover, Fokus, deaktiviert, Fehler · mit Beschreibung · Gruppe · Karten untereinander und nebeneinander',
  Gallery,
});
