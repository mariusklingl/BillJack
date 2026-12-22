import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { UploadZone, type UploadFile } from './UploadZone.tsx';

const FILES: UploadFile[] = [
  { id: 'a', name: 'beleg-cloudhost-2027-06.pdf', size: 184_000, state: 'uploading', progress: 62 },
  {
    id: 'b',
    name: 'pixelsoft-rechnung-juni.png',
    size: 1_200_000,
    state: 'done',
    reason: 'als Beleg angelegt',
  },
  {
    id: 'c',
    name: 'scan-kassenbuch-2027.pdf',
    size: 24_600_000,
    state: 'rejected',
    reason: 'Die Datei ist größer als 20 MB. Verkleinere den Scan oder teile ihn auf.',
  },
];

function Gallery() {
  return (
    <>
      <GallerySection title="Zone – Zustände">
        <GalleryRow label="Ruhend">
          <GallerySlot wide>
            <UploadZone shortcut="B" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Datei darüber (dragover)">
          <GallerySlot wide>
            <UploadZone shortcut="B" dragover dragCount={2} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus (Tastatur auf „auswählen“)">
          <GallerySlot wide>
            <UploadZone shortcut="B" {...forced('focus')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Hover">
          <GallerySlot wide>
            <UploadZone shortcut="B" {...forced('hover')} />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert (Grund im Titel)">
          <GallerySlot wide>
            <UploadZone
              shortcut="U"
              disabled
              title="Der Juni 2027 ist abgeschlossen – Belege nur per Korrektur"
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="compact – eine Datei">
        <GalleryRow label="Ruhend">
          <GallerySlot wide>
            <UploadZone variant="compact" shortcut="U" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Datei darüber">
          <GallerySlot wide>
            <UploadZone variant="compact" dragover dragCount={1} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Mit Dateiliste – lädt, fertig, abgelehnt">
        <GalleryRow label="Belegliste (SCR-30)">
          <GallerySlot wide>
            <UploadZone shortcut="B" files={FILES} onRemove={() => {}} />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="page – über dem Hauptbereich, nur beim Ziehen (statisch gezeigt)">
        <GalleryRow label="Beim Ziehen">
          <GallerySlot wide>
            <div className="relative h-content-text min-h-16 rounded-panel border-hairline border-line bg-surface-raised">
              <UploadZone variant="page" dragover dragCount={3} />
            </div>
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'UploadZone',
  summary: 'Zone · compact · page · ruhend · dragover · Fokus · hover · gesperrt · Dateiliste',
  Gallery,
});
