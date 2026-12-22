import { defineGallery, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Chart } from './index.ts';

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun'] as const;
const SERIES = {
  income: [180000, 220000, 150000, 310000, 261000, 90000],
  expense: [41000, 38000, 52000, 61000, 41295, 12000],
  profit: [139000, 182000, 98000, 249000, 219705, 78000],
  totals: { income: 1211000, expense: 245295, profit: 965705 },
};
const POINTS = [
  { date: '2027-01-01', cents: 420000 },
  { date: '2027-02-01', cents: 510000 },
  { date: '2027-03-01', cents: 480000 },
  { date: '2027-04-01', cents: 690000 },
  { date: '2027-05-01', cents: 640000 },
  { date: '2027-06-11', cents: 735000 },
];
const EMPTY = {
  income: [null, null, null, null, null, null],
  expense: [null, null, null, null, null, null],
};

function Gallery() {
  return (
    <>
      <GallerySection title="Balken · 6 Monate · laufender Monat (Juni) · Gewinn im tfoot">
        <GallerySlot wide className="w-full">
          <Chart
            title="Monatsverlauf"
            meta="Januar bis Juni 2027"
            series={SERIES}
            months={MONTHS}
            currentIndex={5}
          />
        </GallerySlot>
      </GallerySection>
      <GallerySection title="Lädt">
        <Chart
          title="Monatsverlauf"
          meta="Januar bis Juni 2027"
          series={SERIES}
          months={MONTHS}
          state="loading"
        />
      </GallerySection>
      <GallerySection title="Leer">
        <Chart
          title="Monatsverlauf"
          meta="Januar bis Juni 2027"
          series={EMPTY}
          months={MONTHS}
          state="empty"
          emptyText="Noch keine Buchungen in 2027"
        />
      </GallerySection>
      <GallerySection title="Verlaufslinie mit Grenzwert">
        <GallerySlot wide>
          <Chart
            variant="line"
            title="Umsatz"
            meta="Geschäftskonto · 01.01.–11.06.2027"
            series={POINTS}
            limit={{ cents: 2500000, label: 'Grenze 25.000 €' }}
          />
        </GallerySlot>
      </GallerySection>
      <GallerySection title="Verlaufslinie – Kontostand">
        <GallerySlot wide>
          <Chart
            variant="line"
            title="Kontostand"
            meta="Geschäftskonto · 01.01.–11.06.2027"
            series={POINTS}
          />
        </GallerySlot>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Chart',
  summary:
    'Balken über ihrer Wertetabelle im selben Raster · Verlaufslinie · lädt/leer · handgeschriebenes SVG, keine Diagrammbibliothek · kein Tooltip und keine Pfeiltasten (UI-CANDIDATE)',
  Gallery,
});
