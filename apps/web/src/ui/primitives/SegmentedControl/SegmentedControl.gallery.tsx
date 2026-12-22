import { ChartColumn, List } from 'lucide-react';
import { defineGallery, forced, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { SegmentedControl } from './SegmentedControl.tsx';

const PERIODS = [
  { value: 'month', label: 'Monat' },
  { value: 'quarter', label: 'Quartal' },
  { value: 'year', label: 'Jahr' },
] as const;

function Gallery() {
  return (
    <>
      <GallerySection title="Zustände (32 gesamt, Segment 30)">
        <GalleryRow label="Gewählt „Jahr“">
          <SegmentedControl aria-label="Zeitraum" items={PERIODS} defaultValue="year" />
        </GalleryRow>
        <GalleryRow label="Hover „Quartal“ (Zeiger) · Fokus „Monat“ (Tastatur)">
          <SegmentedControl
            aria-label="Zeitraum"
            defaultValue="year"
            items={[
              { value: 'month', label: 'Monat', ...forced('focus') },
              { value: 'quarter', label: 'Quartal' },
              { value: 'year', label: 'Jahr' },
            ]}
          />
        </GalleryRow>
        <GalleryRow label="Ein Segment deaktiviert (Grund als Tooltip)">
          <SegmentedControl
            aria-label="Zeitraum"
            defaultValue="month"
            items={[
              { value: 'month', label: 'Monat' },
              { value: 'quarter', label: 'Quartal' },
              {
                value: 'year',
                label: 'Jahr',
                disabled: true,
                disabledReason: 'Erst ab Januar 2028 – das Jahr 2027 läuft noch',
              },
            ]}
          />
        </GalleryRow>
        <GalleryRow label="Mit Symbol (Ansicht)">
          <SegmentedControl
            aria-label="Ansicht"
            defaultValue="list"
            items={[
              { value: 'list', label: 'Liste', icon: List },
              { value: 'chart', label: 'Diagramm', icon: ChartColumn },
            ]}
          />
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'SegmentedControl',
  summary: 'zwei bis vier Segmente · gewählt, hover, Fokus, deaktiviert mit Grund · mit Symbol',
  Gallery,
});
