import { Lock } from 'lucide-react';
import {
  defineGallery,
  GalleryColumn,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { Button } from '../Button/index.ts';
import { Input } from '../Input/index.ts';
import { FormField } from './FormField.tsx';
import { FormFieldGroup, FormFieldRangeSeparator } from './FormFieldGroup.tsx';
import { FormSection, FormSectionStatus } from './FormSection.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Gestapelt (Standard) – Label über dem Feld">
        <GalleryRow label="Label + Feld">
          <GallerySlot>
            <FormField label="Betreff">
              <Input defaultValue="Rechnung – Website-Pflege Juni 2027" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Pflicht (*)">
          <GallerySlot>
            <FormField label="Rechnungsdatum" required>
              <Input defaultValue="14.06.2027" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit Hilfetext">
          <GallerySlot>
            <FormField label="Zahlungsziel" hint="fällig am 28.06.2027">
              <Input defaultValue="14 Tage" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit Zusatz rechts im Kopf">
          <GallerySlot>
            <FormField label="Kopftext" aside="82 / 500">
              <Input
                multiline
                defaultValue="Guten Tag, vielen Dank für die Zusammenarbeit. Ich berechne folgende Leistungen:"
              />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler (sagt, was zu tun ist)">
          <GallerySlot>
            <FormField
              label="Leistungszeitraum bis"
              required
              error="Das Ende liegt vor dem Beginn. Wähle ein Datum ab 01.06.2027."
            >
              <Input defaultValue="30.05.2027" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Warnung (Speichern geht)">
          <GallerySlot>
            <FormField
              label="Belegnummer"
              warning="Gleiche Nummer und gleicher Lieferant wie Beleg vom 08.06.2027."
            >
              <Input defaultValue="88213" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert (Grund als Hilfe)">
          <GallerySlot>
            <FormField label="Rechnungsnummer" disabled hint="Nächste Nummer: RE-2048">
              <Input defaultValue="wird beim Festschreiben vergeben" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nur lesen (festgeschrieben)">
          <GallerySlot>
            <FormField
              label="Rechnungsnummer"
              hint="Festgeschrieben am 14.06.2027 – ändern nur per Korrektur."
            >
              <Input defaultValue="RE-2044" readOnly icon={Lock} />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Geheimnis (nie angezeigt)">
          <GallerySlot>
            <FormField label="Postfach-Passwort">
              <FormField.Secret objectName="Passwort" setAt="02.03.2027" setBy="Jana Petersen" />
            </FormField>
          </GallerySlot>
          <GallerySlot>
            <FormField label="FTP-Zugang der Sicherung">
              <FormField.Secret objectName="Passwort" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fester Pflichttext">
          <GallerySlot wide>
            <FormField
              label="Hinweis zur Kleinunternehmerregelung"
              aside="wird automatisch gesetzt"
            >
              <FormField.Fixed>
                Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).
              </FormField.Fixed>
            </FormField>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Nebeneinander – Label links, feste Breite (Einstellungen, Sheets)">
        <GalleryRow label="Label · Pflicht · Hilfe">
          <GallerySlot wide>
            <FormField
              layout="inline"
              label="Firmenname"
              required
              hint="Steht im Briefkopf jeder Rechnung."
            >
              <Input defaultValue="Nordlicht Webstudio" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler">
          <GallerySlot wide>
            <FormField
              layout="inline"
              label="IBAN"
              required
              error="Die IBAN ist zu kurz. Gib alle 22 Zeichen ein, z. B. DE00 1234 5678 9012 3456 78."
            >
              <Input defaultValue="DE00 1234 5678 9012" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Klein (sm, z. B. im Sheet)">
          <GallerySlot wide>
            <FormField layout="inline-sm" label="Kundennummer">
              <Input defaultValue="1003" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Feldgruppe – ein Label, mehrere Felder (fieldset + legend)">
        <GalleryRow label="PLZ + Ort (split, 1 : 3)">
          <GallerySlot>
            <FormFieldGroup label="PLZ und Ort" required variant="split">
              <Input inputMode="numeric" defaultValue="24143" aria-label="PLZ" />
              <Input defaultValue="Kiel" aria-label="Ort" />
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gleich breit (equal, Standard)">
          <GallerySlot>
            <FormFieldGroup label="Ansprechperson">
              <Input defaultValue="Tobias" aria-label="Vorname" />
              <Input defaultValue="Lenz" aria-label="Nachname" />
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Bereich von – bis (range)">
          <GallerySlot>
            <FormFieldGroup label="Leistungszeitraum" variant="range">
              <Input defaultValue="01.06.2027" aria-label="Leistungszeitraum von" />
              <FormFieldRangeSeparator />
              <Input defaultValue="30.06.2027" aria-label="Leistungszeitraum bis" />
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gruppe mit Fehler">
          <GallerySlot>
            <FormFieldGroup
              label="PLZ und Ort"
              required
              variant="split"
              error="Gib eine fünfstellige Postleitzahl ein."
            >
              <Input inputMode="numeric" defaultValue="2414" aria-label="PLZ" invalid />
              <Input defaultValue="Kiel" aria-label="Ort" />
            </FormFieldGroup>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Formularabschnitt – Editor (wie A-SCR-21)">
        <GallerySlot wide className="w-full max-w-popover">
          <FormSection
            title="Empfänger"
            aside={<Button variant="link">Anschrift bearbeiten</Button>}
          >
            <FormField label="Kontakt" hint="Werftstraße 8 · 24143 Kiel · Kundennr. 1003">
              <Input defaultValue="Tischlerei Holzwerk GmbH" />
            </FormField>
          </FormSection>
          <FormSection title="Rechnungsdaten" aside="* Pflichtfeld" columns="auto">
            <FormField label="Rechnungsdatum" required>
              <Input defaultValue="14.06.2027" />
            </FormField>
            <FormField label="Zahlungsziel" hint="fällig am 28.06.2027">
              <Input defaultValue="14 Tage" />
            </FormField>
            <FormFieldGroup label="Leistungszeitraum" variant="range" className="col-span-full">
              <Input defaultValue="01.06.2027" aria-label="Leistungszeitraum von" />
              <FormFieldRangeSeparator />
              <Input defaultValue="30.06.2027" aria-label="Leistungszeitraum bis" />
            </FormFieldGroup>
          </FormSection>
          <FormSection title="Texte" aside={<Button variant="link">Textvorlage: Standard</Button>}>
            <FormField label="Betreff" required>
              <Input defaultValue="Rechnung – Website-Pflege Juni 2027" />
            </FormField>
          </FormSection>
        </GallerySlot>
      </GallerySection>

      <GallerySection title="Formularabschnitt – Einstellungen (Erklärung, Speichern je Abschnitt)">
        <GalleryColumn>
          <FormSection
            variant="settings"
            title="Unternehmen"
            description="Diese Angaben stehen im Briefkopf und in der Fußzeile jeder Rechnung."
            footer={
              <>
                <FormSectionStatus state="dirty" />
                <Button variant="quiet">Verwerfen</Button>
                <Button variant="primary" shortcut="⌘S">
                  Speichern
                </Button>
              </>
            }
          >
            <FormField layout="inline" label="Inhaberin" required>
              <Input defaultValue="Jana Petersen" />
            </FormField>
            <FormField layout="inline" label="Straße und Nr." required>
              <Input defaultValue="Musterweg 12" />
            </FormField>
            <FormField
              layout="inline"
              label="Steuernummer"
              hint="Pflichtangabe auf Rechnungen, wenn keine USt-IdNr. vorhanden ist."
            >
              <Input defaultValue="12/345/67890" />
            </FormField>
          </FormSection>
          <FormSection
            variant="settings"
            title="Rechnungsnummern"
            description="Das Format gilt für alle neuen Rechnungen."
            footer={<FormSectionStatus state="saved">Gespeichert · 12.06.2027</FormSectionStatus>}
          >
            <FormField layout="inline" label="Präfix">
              <Input defaultValue="RE-" />
            </FormField>
          </FormSection>
        </GalleryColumn>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'FormField',
  summary:
    'Label · Pflicht · Hilfe · Fehler · Warnung · Geheimnis · fester Pflichttext · gestapelt/nebeneinander · Feldgruppe · Abschnitt Editor/Einstellungen',
  Gallery,
});
