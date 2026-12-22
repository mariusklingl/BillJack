import { Ellipsis, Lock, Printer } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button, IconButton } from '../Button/index.ts';
import { TooltipBubble } from './Tooltip.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Inhalt">
        <GalleryRow label="Nur Text – Name eines Symbol-Buttons">
          <div className="flex flex-col items-start gap-2">
            <IconButton variant="quiet" icon={Ellipsis} label="Weitere Aktionen" />
            <TooltipBubble content="Weitere Aktionen" />
          </div>
        </GalleryRow>
        <GalleryRow label="Mit Kürzel (eine Taste)">
          <div className="flex flex-col items-start gap-2">
            <IconButton variant="quiet" icon={Printer} label="Drucken" />
            <TooltipBubble content="Nächste Bewegung" shortcut="J" />
          </div>
        </GalleryRow>
        <GalleryRow label="Mit Kombination und Folge">
          <div className="flex gap-6">
            <TooltipBubble content="Speichern" shortcut="⌘S" />
            <TooltipBubble content="Zu Rechnungen" shortcut={['G', 'R']} />
          </div>
        </GalleryRow>
        <GalleryRow label="Mehrzeilig – Grund am deaktivierten Button">
          <div className="flex flex-col items-start gap-2">
            <Button variant="primary" aria-disabled="true" disabled={false}>
              Festschreiben
            </Button>
            <TooltipBubble
              content="Noch nicht möglich"
              sub="Das Leistungsdatum fehlt. Ergänze es unter „Rechnungsdaten“."
            />
          </div>
        </GalleryRow>
        <GalleryRow label="Erklärung am Schloss">
          <div className="flex items-center gap-2">
            <Lock aria-hidden="true" className="size-icon text-muted" />
            <TooltipBubble content="Festgeschrieben" sub="Ändern nur per Korrektur." />
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Tooltip',
  summary:
    'Name · Kürzel · Folge · Grund an deaktivierten Buttons · statisch im Fluss gezeigt (die echte Fläche schwebt in z-tooltip, Verhalten in den Tests)',
  Gallery,
});
