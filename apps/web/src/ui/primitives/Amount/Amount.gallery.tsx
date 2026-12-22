import { defineGallery, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Amount } from './Amount.tsx';

const ROWS = [
  {
    label: 'Eingang (+)',
    note: 'Zahlung Bäckerei Sonnenkorn',
    amount: <Amount value={3999} sign="always" />,
  },
  {
    label: 'Ausgang (−) – nicht rot',
    note: 'Lastschrift Cloudhost AG',
    amount: <Amount value={-3031} sign="always" />,
  },
  {
    label: 'Neutral (ohne Vorzeichen)',
    note: 'Rechnungsbetrag RE-2045',
    amount: <Amount value={207000} />,
  },
  {
    label: 'Ruhig (regular)',
    note: 'Wertetabelle, Fakten',
    amount: <Amount value={1248000} weight="regular" />,
  },
  { label: 'Offen / Rest', note: 'RE-2047, teilbezahlt', amount: <Amount value={9} of={3999} /> },
  {
    label: 'Storniert',
    note: 'RE-2042, durch GU-1003 storniert',
    amount: <Amount value={12000} variant="void" />,
  },
  {
    label: 'Fremdwährung',
    note: 'Pixelsoft Inc., Kartenzahlung',
    amount: <Amount value={-1040} original={{ value: 1190, currency: 'USD' }} />,
  },
  {
    label: 'Gestapelt (Zelle)',
    note: 'Fremdwährung in schmaler Spalte',
    amount: <Amount value={-1040} original={{ value: 1190, currency: 'USD' }} variant="stacked" />,
  },
  {
    label: 'Summe (total)',
    note: 'unter der Doppellinie',
    amount: <Amount value={1016460} weight="total" />,
  },
];

function Gallery() {
  return (
    <>
      <GallerySection title="Darstellungen (Größe Tabelle, 14/20 600)">
        <table className="border-separate border-spacing-0">
          <tbody>
            {ROWS.map((row) => (
              <tr key={row.label}>
                <th
                  scope="row"
                  className="text-meta text-muted py-2 pr-4 text-start font-regular whitespace-nowrap"
                >
                  {row.label}
                </th>
                <td className="py-2 pr-4 text-end align-middle">{row.amount}</td>
                <th
                  scope="row"
                  className="text-meta text-muted py-2 text-start font-regular whitespace-nowrap"
                >
                  {row.note}
                </th>
              </tr>
            ))}
          </tbody>
        </table>
      </GallerySection>

      <GallerySection title="Größen">
        <GalleryRow label="table · 14/20">
          <Amount value={3999} />
        </GalleryRow>
        <GalleryRow label="strong · 16/22">
          <Amount value={3999} size="strong" />
        </GalleryRow>
        <GalleryRow label="title · 28/36">
          <Amount value={3999} size="title" sign="always" />
        </GalleryRow>
        <GalleryRow label="figure · 40/48 (Kennzahl)">
          <Amount value={1016460} size="figure" />
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Amount',
  summary:
    'Betrag · Vorzeichen · ruhig · Rest von Gesamt · storniert · Fremdwährung · gestapelt · Summe · Größen',
  Gallery,
});
