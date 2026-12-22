import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { FormField } from '../FormField/index.ts';
import { Input } from '../Input/index.ts';
import { Disclosure } from './Disclosure.tsx';

function Fields() {
  return (
    <div className="grid grid-cols-2 gap-4">
      <FormField label="Kostenstelle">
        <Input />
      </FormField>
      <FormField label="Bestellnummer des Kunden" hint="Steht auf der Rechnung.">
        <Input />
      </FormField>
      <FormField label="Interne Notiz" className="col-span-full">
        <Input multiline="auto" />
      </FormField>
    </div>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Zustände des Auslösers">
        <GalleryRow label="zu">
          <GallerySlot wide>
            <Disclosure title="Weitere Felder">
              <Fields />
            </Disclosure>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="zu · hover">
          <GallerySlot wide>
            <Disclosure title="Weitere Felder" {...forced('hover')}>
              <Fields />
            </Disclosure>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="zu · Fokus">
          <GallerySlot wide>
            <Disclosure title="Weitere Felder" {...forced('focus')}>
              <Fields />
            </Disclosure>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="deaktiviert">
          <GallerySlot wide>
            <Disclosure title="Weitere Felder" disabled>
              <Fields />
            </Disclosure>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Offen – mit Feldern darin">
        <GalleryRow label="auf (Formularabschnitt)">
          <GallerySlot wide>
            <Disclosure title="Weitere Felder" defaultOpen>
              <Fields />
            </Disclosure>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Disclosure',
  summary: 'Weitere Felder auf- und zuklappen · zu · hover · Fokus · deaktiviert · offen',
  Gallery,
});
