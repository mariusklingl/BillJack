import { SlidersHorizontal } from 'lucide-react';
import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Button } from '../Button/index.ts';
import { FormField, FormFieldGroup, FormFieldRangeSeparator } from '../FormField/index.ts';
import { Input } from '../Input/index.ts';
import { PopoverPanel } from './Popover.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Fläche – statisch im Fluss (die echte schwebt in z-popover)">
        <GalleryRow label="Filter „Zeitraum“ · Kopf, Inhalt, Fuß">
          <PopoverPanel
            title="Zeitraum"
            footer={
              <>
                <Button variant="quiet">Zurücksetzen</Button>
                <Button variant="primary">Anwenden</Button>
              </>
            }
          >
            <FormFieldGroup label="Von – bis" variant="range">
              <Input aria-label="Von" defaultValue="01.06.2027" />
              <FormFieldRangeSeparator />
              <Input aria-label="Bis" defaultValue="30.06.2027" />
            </FormFieldGroup>
          </PopoverPanel>
        </GalleryRow>
        <GalleryRow label="Breite nach Inhalt (auto) · ohne Kopf">
          <PopoverPanel width="auto">
            <FormField label="Kategorie">
              <Input defaultValue="Software" />
            </FormField>
          </PopoverPanel>
        </GalleryRow>
        <GalleryRow label="Auslöser">
          <Button
            variant="secondary"
            icon={SlidersHorizontal}
            aria-haspopup="dialog"
            aria-expanded="false"
          >
            Filter
          </Button>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Popover',
  summary:
    'Fläche mit Kopf, Inhalt und Fuß · fest (460) oder nach Inhalt · Ausrichtung start/end · öffnet im Portal (Verhalten in den Tests)',
  Gallery,
});
