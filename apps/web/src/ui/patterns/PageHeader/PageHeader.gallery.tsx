import { ChevronDown, Download, Eye, Lock, Plus, Send } from 'lucide-react';
import type { ReactNode } from 'react';
import { defineGallery, forced, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Amount } from '../../primitives/Amount/index.ts';
import { Button, ButtonSplit, IconButton } from '../../primitives/Button/index.ts';
import { Progress } from '../../primitives/Progress/index.ts';
import { KeyboardBar, type KeyboardBarItem } from '../KeyboardBar/index.ts';
import { StatusBadge } from '../../primitives/Badge/index.ts';
import {
  PageHeader,
  PageHeaderAside,
  PageHeaderCrumbs,
  PageHeaderEyebrow,
  PageHeaderNote,
  PageHeaderSaveState,
  PageHeaderStats,
} from './PageHeader.tsx';

function Money({ cents }: { cents: number }) {
  return <Amount value={cents} />;
}

const WORKBENCH_KEYS: readonly KeyboardBarItem[] = [
  { keys: ['J', 'K'], label: 'nächste / vorige' },
  { keys: ['↵'], label: 'Vorschlag annehmen' },
  { keys: ['S'], label: 'suchen' },
  { keys: ['X'], label: 'ignorieren' },
  { keys: ['⌘K'], label: 'Palette' },
];

const RECHNUNGEN = { label: 'Rechnungen', href: '#rechnungen' } as const;

function Frame({ children }: { children: ReactNode }) {
  return <div className="min-w-0 py-2">{children}</div>;
}

function Gallery() {
  return (
    <>
      <GallerySection title="Liste – Titel, Kennzahlen, Hauptaktion oben rechts">
        <Frame>
          <PageHeader
            title="Rechnungen"
            subtitle={
              <PageHeaderStats
                items={[
                  { label: 'Offen', value: <Money cents={223008} /> },
                  { label: 'davon überfällig', value: <Money cents={12000} /> },
                ]}
              />
            }
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button icon={Download}>Exportieren</Button>
                    <Button variant="primary" icon={Plus} shortcut="N">
                      Rechnung schreiben
                    </Button>
                  </>
                }
              />
            }
          />
        </Frame>
      </GallerySection>

      <GallerySection title="Editor – Brotkrume, Status, Speicherstatus, Hinweis unter der Hauptaktion">
        <Frame>
          <PageHeader
            title="Neue Rechnung"
            context={<PageHeaderCrumbs items={[RECHNUNGEN, { label: 'Neu' }]} />}
            status={
              <>
                <StatusBadge status="draft" />
                <PageHeaderSaveState state="saved">
                  Entwurf gespeichert · vor 4 Sek.
                </PageHeaderSaveState>
              </>
            }
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button icon={Eye}>Vorschau als PDF</Button>
                    <Button variant="primary" icon={Lock} shortcut="⌘↵">
                      Festschreiben
                    </Button>
                  </>
                }
                note={
                  <PageHeaderNote>
                    Die Nummer wird erst beim Festschreiben vergeben – nächste:{' '}
                    <strong>RE-2048</strong>. Danach ist die Rechnung unveränderlich.
                  </PageHeaderNote>
                }
              />
            }
          />
        </Frame>
        <GalleryRow label="Speicherstatus">
          <PageHeaderSaveState state="saved">Entwurf gespeichert · vor 4 Sek.</PageHeaderSaveState>
          <PageHeaderSaveState state="saving" />
          <PageHeaderSaveState state="error" onRetry={() => undefined} />
        </GalleryRow>
        <GalleryRow label="Brotkrume: normal · Link hover">
          <PageHeaderCrumbs items={[RECHNUNGEN, { label: 'RE-2044' }]} />
          <PageHeaderCrumbs
            items={[{ ...RECHNUNGEN, linkProps: forced('hover') }, { label: 'RE-2044' }]}
          />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Detail – festgeschrieben, Untertitel, geteilte Hauptaktion">
        <Frame>
          <PageHeader
            title="RE-2044"
            context={<PageHeaderCrumbs items={[RECHNUNGEN, { label: 'RE-2044' }]} />}
            status={
              <>
                <StatusBadge status="open" />
                <StatusBadge status="locked" />
              </>
            }
            subtitle={
              <span className="text-body text-muted">
                Bäckerei Sonnenkorn · <Money cents={3999} /> · fällig 21.06.2027
              </span>
            }
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button>Korrektur anlegen</Button>
                    <ButtonSplit>
                      <Button variant="primary" icon={Send} shortcut="⌘↵">
                        Senden
                      </Button>
                      <IconButton
                        variant="primary"
                        icon={ChevronDown}
                        label="Weitere Versandarten"
                        aria-haspopup="menu"
                        aria-expanded={false}
                      />
                    </ButtonSplit>
                  </>
                }
              />
            }
          />
        </Frame>
      </GallerySection>

      <GallerySection title="Übersicht – Datum statt Brotkrume">
        <Frame>
          <PageHeader
            title="Übersicht"
            context={<PageHeaderEyebrow>Montag, 14. Juni 2027</PageHeaderEyebrow>}
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button shortcut="B">Beleg hochladen</Button>
                    <Button shortcut="I">Kontoauszug importieren</Button>
                    <Button variant="primary" shortcut="N">
                      Rechnung schreiben
                    </Button>
                  </>
                }
              />
            }
          />
        </Frame>
      </GallerySection>

      <GallerySection title="Note reason – Grund für die gesperrte Hauptaktion (aria-describedby am Knopf)">
        <Frame>
          <PageHeader
            title="Neue Rechnung"
            context={<PageHeaderCrumbs items={[RECHNUNGEN, { label: 'Neu' }]} />}
            status={<StatusBadge status="draft" />}
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button>Vorschau als PDF</Button>
                    <Button
                      variant="primary"
                      icon={Lock}
                      shortcut="⌘↵"
                      disabled
                      aria-describedby="gallery-reason"
                    >
                      Festschreiben
                    </Button>
                  </>
                }
                note={
                  <PageHeaderNote tone="reason" id="gallery-reason">
                    Noch nicht möglich: Es fehlen <strong>Leistungsdatum</strong> und{' '}
                    <strong>Leistungsort</strong>.
                  </PageHeaderNote>
                }
              />
            }
          />
        </Frame>
      </GallerySection>

      <GallerySection title="Note role – Rolle „Lesen“: Hinweis als eigene Zeile, Hauptaktion mit Grund">
        <Frame>
          <PageHeader
            title="RE-2044"
            context={<PageHeaderCrumbs items={[RECHNUNGEN, { label: 'RE-2044' }]} />}
            status={<StatusBadge status="open" />}
            subtitle={
              <span className="text-body text-muted">
                Bäckerei Sonnenkorn · <Money cents={3999} /> · fällig 21.06.2027
              </span>
            }
            aside={
              <PageHeaderAside
                actions={
                  <>
                    <Button icon={Download}>PDF herunterladen</Button>
                    <Button
                      variant="primary"
                      icon={Send}
                      shortcut="⌘↵"
                      disabled
                      aria-describedby="gallery-role-reason"
                    >
                      Senden
                    </Button>
                  </>
                }
                note={
                  <PageHeaderNote tone="reason" id="gallery-role-reason">
                    Nur für Mitglieder mit Schreibrecht.
                  </PageHeaderNote>
                }
              />
            }
            note={
              <PageHeaderNote tone="role">
                <strong>Nur lesen</strong> – du kannst hier nichts ändern. Ansehen und exportieren
                geht.
              </PageHeaderNote>
            }
          />
        </Frame>
        <GalleryRow label="Rolle Mitarbeit an Steuer- und Mitglieder-Einstellungen">
          <PageHeaderNote tone="role" icon={Lock}>
            <strong>Mitarbeit</strong> – diese Angaben ändert nur die Inhaberin.
          </PageHeaderNote>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="variant workbench – Fortschritt + Tastaturleiste statt Hauptaktion">
        <Frame>
          <PageHeader
            variant="workbench"
            title="Zuordnen"
            context={
              <PageHeaderCrumbs
                items={[{ label: 'Bank', href: '#bank' }, { label: 'Geschäftskonto' }]}
              />
            }
            subtitle={
              <span className="text-body text-muted">Geschäftskonto · Import vom 11.06.2027</span>
            }
            aside={
              <Progress
                align="end"
                value={6}
                max={14}
                label="erledigt"
                description="Noch 8, dann ist der Juni fertig."
              />
            }
            toolbar={<KeyboardBar items={WORKBENCH_KEYS} />}
          />
        </Frame>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'PageHeader',
  summary:
    'Seitenkopf · Liste, Editor mit Speicherstatus, Detail, Übersicht, Notes reason/role, Arbeitsplatz',
  Gallery,
});
