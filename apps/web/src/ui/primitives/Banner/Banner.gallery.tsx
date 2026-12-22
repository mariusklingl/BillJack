import { RotateCw } from 'lucide-react';
import { defineGallery, GalleryColumn, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button } from '../Button/index.ts';
import { Banner } from './Banner.tsx';

const noop = () => undefined;

function Gallery() {
  return (
    <>
      <GallerySection title="Töne · variant box (im Seitenfluss, unter dem Seitenkopf)">
        <GalleryRow label="Info · schließbar">
          <GalleryColumn className="w-full">
            <Banner
              title="Import fertig: 14 Bewegungen gelesen."
              onDismiss={noop}
              action={
                <Button variant="secondary" size="sm">
                  Zuordnen
                </Button>
              }
            >
              Ordne sie jetzt Rechnungen und Belegen zu.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
        <GalleryRow label="Warnung · schließbar">
          <GalleryColumn className="w-full">
            <Banner
              tone="warning"
              title="Kleinunternehmergrenze: 12.480,00 € von 25.000 €"
              onDismiss={noop}
            >
              Bei 80 % weist du dich darauf hin; ab 25.000 € gilt die Regelbesteuerung.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
        <GalleryRow label="Kritisch · nicht schließbar (bleibt, bis gelöst)">
          <GalleryColumn className="w-full">
            <Banner
              tone="critical"
              title="2 Rechnungen nicht zugestellt"
              action={
                <Button variant="secondary" size="sm">
                  Erneut senden
                </Button>
              }
            >
              Prüfe das Passwort unter Einstellungen › E-Mail.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
        <GalleryRow label="Gesperrter Zeitraum · nicht schließbar">
          <GalleryColumn className="w-full">
            <Banner tone="locked" title="Mai 2027 ist abgeschlossen">
              Änderungen sind nur per Korrektur im laufenden Monat möglich.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="variant page – über die Seitenbreite, über dem Seitenkopf">
        <GalleryRow label="page">
          <GalleryColumn className="w-full">
            <Banner variant="page" tone="warning" title="Du bist offline.">
              Änderungen werden gespeichert, sobald die Verbindung zurück ist.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="variant inline – innerhalb einer Karte (und in Dialog, Sheet)">
        <GalleryRow label="inline">
          <GalleryColumn className="w-full">
            <Banner variant="inline" tone="info" title="Ändert nur der Inhaber" />
            <Banner
              variant="inline"
              tone="critical"
              title="Das Speichern hat nicht geklappt."
              action={
                <Button variant="quiet" size="sm">
                  Erneut versuchen
                </Button>
              }
            >
              Deine Eingaben sind noch da.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Muster – Rollenhinweis und „lädt nicht – erneut versuchen“">
        <GalleryRow label="Rollenhinweis Lesen · info · nicht schließbar">
          <GalleryColumn className="w-full">
            <Banner title="Nur lesen – du kannst ansehen und exportieren." />
          </GalleryColumn>
        </GalleryRow>
        <GalleryRow label="Lädt nicht · kritisch mit „Erneut versuchen“">
          <GalleryColumn className="w-full">
            <Banner
              tone="critical"
              title="Die Rechnungen konnten nicht geladen werden."
              action={
                <Button variant="secondary" size="sm" icon={RotateCw}>
                  Erneut versuchen
                </Button>
              }
            >
              Der Server antwortet nicht. Deine Daten sind sicher – versuche es in einem Moment
              erneut.
            </Banner>
          </GalleryColumn>
        </GalleryRow>
        <GalleryRow label="Keine Berechtigung · kritisch ohne Wiederholen">
          <GalleryColumn className="w-full">
            <Banner
              tone="critical"
              title="Dafür fehlt dir die Berechtigung."
              action={
                <Button variant="secondary" size="sm">
                  Arbeitsbereich wechseln
                </Button>
              }
            />
          </GalleryColumn>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Banner',
  summary:
    'info · Warnung · kritisch · gesperrt · box, page, inline · schließbar oder nicht · Rollenhinweis und „lädt nicht“',
  Gallery,
});
