import { useState } from 'react';
import { defineGallery, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { LineItemTable, type LineItem } from './index.ts';

const INITIAL: readonly LineItem[] = [
  {
    id: 'a',
    name: 'Konzeption und Webdesign',
    description: 'Startseite, Unterseiten und Kontaktformular',
    quantity: '12',
    unit: 'Stunden',
    unitPriceCents: 9000,
    amountCents: 108000,
  },
  {
    id: 'b',
    name: 'Hosting',
    description: '',
    quantity: '12',
    unit: 'Monat',
    unitPriceCents: 1500,
    amountCents: 18000,
  },
  {
    id: 'c',
    name: 'Schulung',
    description: 'Pflege der Inhalte',
    quantity: '',
    unit: 'pauschal',
    unitPriceCents: 25000,
    amountCents: 25000,
    error: { field: 'quantity', message: 'Menge fehlt' },
  },
];
const RECEIPT: readonly LineItem[] = [
  {
    id: 'r1',
    name: 'Büromaterial',
    description: 'Papier und Toner',
    quantity: '1',
    unit: '',
    unitPriceCents: null,
    amountCents: 4290,
  },
  {
    id: 'r2',
    name: 'Software',
    description: 'Jahreslizenz',
    quantity: '1',
    unit: '',
    unitPriceCents: null,
    amountCents: 11900,
  },
];

const TOTAL = { label: 'Gesamtbetrag', cents: 151000 };
let counter = 0;
const blank = (): LineItem => ({
  id: `new-${String(++counter)}`,
  name: '',
  description: '',
  quantity: '1',
  unit: 'Stunden',
  unitPriceCents: null,
  amountCents: null,
});

function Editable({
  stacked = false,
  columns = 'invoice',
  initial = INITIAL,
}: {
  stacked?: boolean;
  columns?: 'invoice' | 'receipt';
  initial?: readonly LineItem[];
}) {
  const [items, setItems] = useState(initial);
  return (
    <LineItemTable
      items={items}
      onChange={setItems}
      stacked={stacked}
      columns={columns}
      total={TOTAL}
      onAdd={() => {
        setItems((current) => [...current, blank()]);
      }}
      onPickProduct={() => undefined}
    />
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Rechnung · bearbeitbar · Position 3 mit Fehler · Summenblock (Beträge kommen vom Server)">
        <Editable />
      </GallerySection>
      <GallerySection title="Mit Zwischensumme und Rabatt">
        <LineItemTable
          items={INITIAL.slice(0, 2)}
          total={{ label: 'Gesamtbetrag', cents: 117000 }}
          totals={[
            { label: 'Zwischensumme', cents: 126000 },
            { label: 'Rabatt 7 %', cents: -9000 },
          ]}
          onAdd={() => undefined}
        />
      </GallerySection>
      <GallerySection title="Schmal (stacked) – Formularspalte unter 600">
        <GallerySlot wide>
          <Editable stacked />
        </GallerySlot>
      </GallerySection>
      <GallerySection title="Nur lesen (festgeschrieben)">
        <LineItemTable
          items={INITIAL.slice(0, 2)}
          total={{ label: 'Gesamtbetrag', cents: 126000 }}
          readOnly
        />
      </GallerySection>
      <GallerySection title="Beleg: Kategorie · Beschreibung · Betrag">
        <Editable columns="receipt" initial={RECEIPT} />
      </GallerySection>
      <GallerySection title="Leer">
        <LineItemTable
          items={[]}
          total={{ label: 'Gesamtbetrag', cents: 0 }}
          onAdd={() => undefined}
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'LineItemTable',
  summary:
    'Bearbeitbare Positionstabelle · Rechnung/Beleg · stacked · nur lesen · Fehler in Zelle · Verschieben per Pfeiltasten und Menü (kein dnd-kit)',
  Gallery,
});
