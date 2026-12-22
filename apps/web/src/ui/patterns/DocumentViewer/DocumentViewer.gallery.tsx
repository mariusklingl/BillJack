import { useState } from 'react';
import { defineGallery, GallerySection } from '../../gallery/index.ts';
import { Button } from '../../primitives/Button/index.ts';
import { InvoiceDocument } from '../InvoiceDocument/index.ts';
import { SAMPLE_DOCUMENT, SAMPLE_LAYOUT } from '../InvoiceDocument/sample-document.ts';
import { DocumentViewer } from './index.ts';

const noop = () => undefined;

function Interactive() {
  const [zoom, setZoom] = useState<number | 'fit'>('fit');
  const [page, setPage] = useState(1);
  return (
    <DocumentViewer
      label="Rechnung RE-2044"
      fileName="RE-2044.pdf"
      page={page}
      pageCount={2}
      onPageChange={setPage}
      zoom={zoom}
      onZoomChange={setZoom}
      onDownload={noop}
    >
      <InvoiceDocument document={SAMPLE_DOCUMENT} layout={SAMPLE_LAYOUT} />
    </DocumentViewer>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Rechnungs-PDF (InvoiceDocument im Slot)">
        <Interactive />
      </GallerySection>
      <GallerySection title="Live-Vorschau – ohne Zoom und Herunterladen">
        <DocumentViewer label="Vorschau" kind="live">
          <InvoiceDocument document={{ ...SAMPLE_DOCUMENT, number: null }} layout={SAMPLE_LAYOUT} />
        </DocumentViewer>
      </GallerySection>
      <GallerySection title="Lädt">
        <DocumentViewer label="Rechnung RE-2044" state="loading" />
      </GallerySection>
      <GallerySection title="Fehler">
        <DocumentViewer label="Beleg" state="error" onRetry={noop} onDownload={noop} />
      </GallerySection>
      <GallerySection title="Leer (Slot für eine kompakte Upload-Zone)">
        <DocumentViewer
          label="Beleg"
          state="empty"
          emptySlot={
            <Button variant="secondary" size="sm">
              Datei wählen
            </Button>
          }
        />
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'DocumentViewer',
  summary:
    'Papier auf Ablage · Kopfleiste (Seite, Zoom, Herunterladen) · PDF/Bild/Live · lädt/Fehler/leer · rendert kein PDF, der Aufrufer liefert die Seite',
  Gallery,
});
