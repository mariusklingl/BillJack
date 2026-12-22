import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { InvoiceDocument } from './index.ts';
import { SAMPLE_DOCUMENT, SAMPLE_LAYOUT, sampleItem } from './sample-document.ts';

function Sheet({ children }: { children: React.ReactNode }) {
  return <div className="w-full max-w-paper-preview shadow-paper">{children}</div>;
}

function Gallery() {
  return (
    <>
      <GallerySection title="Rechnung (festgeschrieben)">
        <Sheet>
          <InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />
        </Sheet>
      </GallerySection>
      <GallerySection title="Entwurf – Marke „Entwurf“, Nummer noch nicht vergeben">
        <Sheet>
          <InvoiceDocument document={{ ...SAMPLE_DOCUMENT, number: null }} layout={SAMPLE_LAYOUT} />
        </Sheet>
      </GallerySection>
      <GallerySection title="Briefpapier – Logo rechts, Falz- und Lochmarke, ohne Rücksendezeile">
        <Sheet>
          <InvoiceDocument
            document={SAMPLE_DOCUMENT}
            layout={{
              ...SAMPLE_LAYOUT,
              logoPosition: 'right',
              foldMarks: true,
              returnAddressLine: false,
            }}
          />
        </Sheet>
      </GallerySection>
      <GallerySection title="Rabatt auf Position und Gesamtrabatt – Rabattspalte nur bei Rabatt">
        <Sheet>
          <InvoiceDocument
            document={{
              ...SAMPLE_DOCUMENT,
              items: [
                sampleItem(
                  1,
                  {
                    name: 'Konzeption',
                    quantityMilli: 3000,
                    unit: 'Std.',
                    unitPriceCents: 8500,
                    discount: { type: 'percent', basisPoints: 750 },
                    discountCents: 1913,
                  },
                  23_587,
                ),
              ],
              subtotalCents: 23_587,
              totalDiscount: { type: 'amount', cents: 587 },
              totalDiscountCents: 587,
              netCents: 23_000,
              grossCents: 23_000,
            }}
            layout={SAMPLE_LAYOUT}
          />
        </Sheet>
      </GallerySection>
      <GallerySection title="Leistung in der EU – Hinweis und USt-IdNr. des Kunden">
        <Sheet>
          <InvoiceDocument
            document={{
              ...SAMPLE_DOCUMENT,
              placeOfSupply: 'EU_B2B',
              recipient: {
                ...SAMPLE_DOCUMENT.recipient,
                country: 'AT',
                vatId: 'ATU12345678',
                addressLines: ['Beispielgasse 2', '1010 Wien'],
              },
              notices: [
                ...SAMPLE_DOCUMENT.notices,
                'Nicht im Inland steuerbare Leistung. Steuerschuldnerschaft des Leistungsempfängers.',
              ],
            }}
            layout={SAMPLE_LAYOUT}
          />
        </Sheet>
      </GallerySection>
      <GallerySection title="Stornorechnung – Bezug unter dem Titel">
        <Sheet>
          <InvoiceDocument
            document={{
              ...SAMPLE_DOCUMENT,
              kind: 'correction',
              number: 'RE-2045',
              correction: {
                kind: 'cancellation',
                invoiceNumber: 'RE-2044',
                invoiceDate: '2027-06-07',
                reason: 'Falscher Empfänger',
              },
            }}
            layout={SAMPLE_LAYOUT}
          />
        </Sheet>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'InvoiceDocument',
  summary:
    'Rechnung als A4-Blatt (Bildschirmdarstellung nach dem DocumentSnapshot) · Entwurf · Briefpapier · Rabatt · EU · Korrektur · Geometrie angenähert (THEME-GAP)',
  Gallery,
});
