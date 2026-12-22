import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Progress, ProgressMeter } from './Progress.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Progress – Fortschritt mit Zahl (wie im Arbeitsplatz-Kopf)">
        <GalleryRow label="align end · mit Satz (Seitenkopf)">
          <Progress
            align="end"
            value={6}
            max={14}
            label="erledigt"
            description="Noch 8, dann ist der Juni fertig."
          />
        </GalleryRow>
        <GalleryRow label="align start · ohne Satz · leer mit Satz">
          <Progress value={3} max={8} label="Aufgaben" />
          <Progress
            value={0}
            max={14}
            label="erledigt"
            description="14 Bewegungen aus dem Import vom 11.06."
          />
        </GalleryRow>
        <GalleryRow label="fertig">
          <Progress
            align="end"
            value={14}
            max={14}
            label="erledigt"
            description="Der Juni ist fertig."
          />
        </GalleryRow>
        <GalleryRow label="fluid – volle Breite (Import, Card)">
          <GallerySlot wide>
            <Progress
              fluid
              value={128}
              max={412}
              label="Zeilen geprüft"
              description="kontoauszug-juni-2027.csv"
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="ProgressMeter – Messbalken mit Grenze und Hochrechnung">
        <GalleryRow label="nahe an der Grenze · Daten 2027">
          <GallerySlot wide>
            <ProgressMeter
              label="Kleinunternehmergrenze 2027"
              value={1248000}
              limit={2500000}
              state="near"
              projection={2140000}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="unter der Grenze · Beispielwerte">
          <GallerySlot wide>
            <ProgressMeter
              label="Kleinunternehmergrenze 2027"
              value={832000}
              limit={2500000}
              state="under"
              projection={1490000}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="über der Grenze · Beispielwerte">
          <GallerySlot wide>
            <ProgressMeter
              label="Kleinunternehmergrenze 2027"
              value={2564000}
              limit={2500000}
              state="over"
              projection={2790000}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Maßstab">
          <span className="text-meta text-muted">
            Der Balken reicht bis 120 % der Grenze, damit „über der Grenze“ sichtbar bleibt; die
            Grenze steht immer bei 83,3 %.
          </span>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Progress',
  summary:
    'Zahl + Balken · Satz · fertig · volle Breite · Messbalken: unter · nahe · über der Grenze',
  Gallery,
});
