import { defineGallery, GalleryRow, GallerySection, GallerySlot } from '../../gallery/index.ts';
import { Timeline, type TimelineItem } from './Timeline.tsx';

const TODAY = '2027-06-14';

const NORMAL: TimelineItem[] = [
  {
    id: 'n1',
    kind: 'payment-matched',
    title: 'Zahlung zugeordnet – bezahlt',
    detail: '39,99 € vom Geschäftskonto, Bewegung vom 11.06.2027',
    actor: { type: 'rule', label: 'RE-Nummer im Zweck' },
    at: '2027-06-11T08:14',
  },
  {
    id: 'n2',
    kind: 'sent',
    title: 'Per E-Mail gesendet',
    detail: 'an rechnung@sonnenkorn.example',
    actor: { type: 'system' },
    at: '2027-06-01T09:15',
  },
  {
    id: 'n3',
    kind: 'committed',
    title: (
      <>
        Festgeschrieben als <strong>RE-2044</strong>
      </>
    ),
    actor: { type: 'user' },
    at: '2027-06-01T09:14',
  },
  {
    id: 'n4',
    kind: 'created',
    title: 'Entwurf erstellt',
    detail: 'aus dem Abo „Wartung & Hosting Basic“',
    actor: { type: 'system' },
    at: '2027-06-01T06:00',
  },
];

const COMPACT: TimelineItem[] = [
  {
    id: 'c1',
    kind: 'cancelled',
    title: (
      <>
        Storniert durch <strong>GU-1003</strong>
      </>
    ),
    detail: 'Grund: Leistungszeitraum falsch, neue Rechnung folgt.',
    actor: { type: 'user' },
    at: '2027-06-09T09:00',
  },
  {
    id: 'c2',
    kind: 'reminder',
    title: 'Erinnerung gesendet',
    actor: { type: 'user' },
    at: '2027-06-05T10:00',
  },
  {
    id: 'c3',
    kind: 'sent',
    title: 'Per E-Mail gesendet',
    actor: { type: 'system' },
    at: '2027-05-12T09:00',
  },
  {
    id: 'c4',
    kind: 'committed',
    title: (
      <>
        Festgeschrieben als <strong>RE-2042</strong>
      </>
    ),
    actor: { type: 'user' },
    at: '2027-05-12T08:50',
  },
  {
    id: 'c5',
    kind: 'created',
    title: 'Entwurf erstellt',
    actor: { type: 'user' },
    at: '2027-05-10T08:00',
  },
];

const CARD: TimelineItem[] = [
  {
    id: 'k1',
    kind: 'send-failed',
    title: 'E-Mail nicht zugestellt',
    detail: 'Postfach lehnt die Anmeldung ab.',
    actor: { type: 'system' },
    at: '2027-06-14T09:12',
  },
  {
    id: 'k2',
    kind: 'overdue',
    title: (
      <>
        <strong>RE-2046</strong> überfällig
      </>
    ),
    actor: { type: 'system' },
    at: '2027-06-02T00:05',
  },
  {
    id: 'k3',
    kind: 'payment-matched',
    title: (
      <>
        <strong>RE-2039</strong> bezahlt
      </>
    ),
    actor: { type: 'rule', label: 'RE-Nummer im Zweck' },
    at: '2027-01-08T10:00',
  },
];

function Gallery() {
  return (
    <>
      <GallerySection title="Normal – Rechnung RE-2044">
        <GalleryRow label="Verlauf">
          <GallerySlot wide>
            <Timeline items={NORMAL} today={TODAY} aria-label="Verlauf von RE-2044" />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Kompakt – Rechnung RE-2042 (im Sheet)">
        <GalleryRow label="Verlauf">
          <GallerySlot>
            <Timeline
              items={COMPACT}
              today={TODAY}
              density="compact"
              aria-label="Verlauf von RE-2042"
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
      <GallerySection title="In der Karte – Kontakt Praxis Dr. Albers">
        <GalleryRow label="Mit älteren Ereignissen">
          <GallerySlot>
            <Timeline
              items={CARD}
              today={TODAY}
              density="compact"
              aria-label="Verlauf Kontakt 1002"
              more={{ count: 6, onShow: () => {} }}
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Timeline',
  summary: 'normal · compact · alle Ereignisarten und Töne · „ältere anzeigen“',
  Gallery,
});
