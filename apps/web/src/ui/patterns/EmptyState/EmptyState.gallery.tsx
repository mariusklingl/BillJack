import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { EmptyState } from './EmptyState.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="size page">
        <GalleryRow label="Erster Start (Rechnungen)">
          <EmptyState
            title="Noch keine Rechnungen"
            description="Kunde wählen, Positionen eintragen, festschreiben – die Nummer vergibt BillJack dabei selbst."
            actions={
              <>
                <Button variant="primary" shortcut="N">
                  Rechnung schreiben
                </Button>
                <Button variant="secondary">Kontakt anlegen</Button>
              </>
            }
          />
        </GalleryRow>
        <GalleryRow label="Keine Treffer (Filter)">
          <EmptyState
            kind="no-results"
            title="Keine Treffer für „Holzwerk“"
            description="Im Filter „Überfällig · 2027“ gibt es keine passende Rechnung."
            actions={<Button variant="secondary">Filter zurücksetzen</Button>}
          />
        </GalleryRow>
        <GalleryRow label="Alles erledigt (Arbeitsplatz Zuordnung)">
          <EmptyState
            kind="done"
            title="Alle 14 Bewegungen zugeordnet"
            description="Der Juni ist fertig."
            actions={<Button variant="secondary">Zur Übersicht</Button>}
          />
        </GalleryRow>
        <GalleryRow label="Fehler beim Laden">
          <EmptyState
            kind="error"
            title="Belege konnten nicht geladen werden"
            description="Der Server antwortet nicht. Prüfe die Verbindung und lade erneut – deine Daten sind sicher."
            actions={<Button variant="secondary">Erneut laden</Button>}
          />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="size inline – in Tabelle und Karte">
        <GalleryRow label="Keine Treffer">
          <EmptyState
            size="inline"
            kind="no-results"
            title="Keine Rechnungen in „Überfällig“"
            description="Alles pünktlich bezahlt."
            actions={<Button variant="quiet">Filter zurücksetzen</Button>}
          />
        </GalleryRow>
        <GalleryRow label="Erster Start (Karte)">
          <EmptyState
            size="inline"
            title="Noch keine Regeln"
            description="Regeln ordnen wiederkehrende Zahlungen selbst zu."
            actions={
              <Button variant="secondary" size="sm">
                Regel anlegen
              </Button>
            }
          />
        </GalleryRow>
        <GalleryRow label="Fehler (Karte)">
          <EmptyState
            size="inline"
            kind="error"
            title="Nicht geladen"
            description="Prüfe die Verbindung und lade erneut."
            actions={<Button variant="quiet">Erneut laden</Button>}
          />
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'EmptyState',
  summary: 'page · inline × erster Start · keine Treffer · erledigt · Fehler',
  Gallery,
});
