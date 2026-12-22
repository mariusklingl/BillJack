import { Banknote } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Tabs, TabsPanel } from './Tabs.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Seiten-Tabs – Inhalte einer Seite (Kontaktdetail)">
        <GalleryRow label="Aktiv „Übersicht“">
          <GallerySlot wide>
            <Tabs
              aria-label="Kontakt"
              defaultValue="overview"
              items={[
                { value: 'overview', label: 'Übersicht' },
                { value: 'invoices', label: 'Rechnungen' },
                { value: 'receipts', label: 'Belege' },
                { value: 'history', label: 'Verlauf' },
              ]}
            >
              <TabsPanel value="overview">Die Übersicht des Kontakts.</TabsPanel>
            </Tabs>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Mit Symbol · deaktivierter Reiter">
          <GallerySlot wide>
            <Tabs
              aria-label="Konto"
              defaultValue="a"
              items={[
                { value: 'a', label: 'Zahlungen', icon: Banknote },
                { value: 'b', label: 'Verlauf', disabled: true },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Status-Tabs – filtern eine Liste, mit Zähler">
        <GalleryRow label="Belege: Offen 8 · Erledigt 6 · Alle 14">
          <GallerySlot wide>
            <Tabs
              aria-label="Belege"
              defaultValue="open"
              items={[
                { value: 'open', label: 'Offen', count: 8, countLabel: '8 offene Belege' },
                { value: 'done', label: 'Erledigt', count: 6, countLabel: '6 erledigte Belege' },
                { value: 'all', label: 'Alle', count: 14, countLabel: '14 Belege' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Rechnungen · „Überfällig“ kritisch · Zusatz rechts">
          <GallerySlot wide>
            <Tabs
              aria-label="Rechnungen"
              defaultValue="open"
              aside="Stand 14.06.2027"
              items={[
                { value: 'draft', label: 'Entwürfe', count: 2, countLabel: '2 Entwürfe' },
                { value: 'open', label: 'Offen', count: 5, countLabel: '5 offene Rechnungen' },
                {
                  value: 'late',
                  label: 'Überfällig',
                  count: 1,
                  countTone: 'critical',
                  countLabel: '1 überfällige Rechnung',
                },
                { value: 'all', label: 'Alle', count: 0, countLabel: '0 Rechnungen' },
              ]}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Tabs',
  summary:
    'Seiten-Tabs und Status-Tabs mit Zähler · aktiv, hover, Fokus, deaktiviert · Zusatz rechts (Links-Fassung asLinks folgt mit dem Router in 0.3b)',
  Gallery,
});
