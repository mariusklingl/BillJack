import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { toColor } from './color.ts';
import { ColorSwatchPicker } from './ColorSwatchPicker.tsx';
import { DOC_SWATCHES, type ColorSwatch } from './swatches.ts';

// States: "Tanne hover · Pflaume Fokus · Graphit gewählt" – forced on the radio of that swatch.
const FORCED: readonly ColorSwatch[] = DOC_SWATCHES.map((swatch, index) => {
  if (index === 2) return { ...swatch, inputProps: forced('hover') };
  if (index === 4) return { ...swatch, inputProps: forced('focus') };
  return swatch;
});

function Gallery() {
  return (
    <>
      <GallerySection title="Standard – Petrol gewählt">
        <GalleryRow label="Akzentfarbe der Dokumentvorlage (Briefpapier)">
          <GallerySlot wide>
            <ColorSwatchPicker defaultValue={toColor('1F4A5C')} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Zustände">
        <GalleryRow label="Tanne hover · Pflaume Fokus · Graphit gewählt">
          <GallerySlot wide>
            <ColorSwatchPicker
              swatches={FORCED}
              defaultValue={toColor('3B3E43')}
              allowCustom={false}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gesperrt">
          <GallerySlot wide>
            <ColorSwatchPicker defaultValue={toColor('2F5D46')} disabled />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Eigene Farbe, zu hell – Kontrastwarnung">
          <GallerySlot wide>
            <ColorSwatchPicker defaultValue={toColor('F2D98B')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Eigene Farbe, ungültig – Fehler">
          <GallerySlot wide>
            <ColorSwatchPicker defaultValue={toColor('1F4A')} invalid />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Nur Vorgaben (allowCustom aus)">
          <GallerySlot wide>
            <ColorSwatchPicker defaultValue={toColor('8A2B36')} allowCustom={false} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'ColorSwatchPicker',
  summary:
    'Acht Vorgaben + eigene Farbe · hover · Fokus · gewählt · Kontrastwarnung · Fehler · gesperrt',
  Gallery,
});
