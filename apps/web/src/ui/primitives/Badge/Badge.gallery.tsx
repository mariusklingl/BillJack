import { Circle, CircleDashed, Lock } from 'lucide-react';
import { defineGallery, GalleryPanel, GalleryRow, GallerySection } from '../../gallery/index.ts';
import { Badge } from './Badge.tsx';
import { StatusBadge } from './StatusBadge.tsx';

function Gallery() {
  return (
    <>
      <GallerySection title="Dokumentstatus (Rechnung, Korrektur)">
        <GalleryRow label="Alle sechs">
          <StatusBadge status="draft" />
          <StatusBadge status="open" />
          <StatusBadge status="overdue" />
          <StatusBadge status="partiallyPaid" />
          <StatusBadge status="paid" />
          <StatusBadge status="cancelled" />
          <StatusBadge status="locked" />
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Bewegungsstatus (Bank)">
        <GalleryRow label="Alle vier">
          <StatusBadge status="open" />
          <StatusBadge status="partiallyAssigned" />
          <StatusBadge status="assigned" />
          <StatusBadge status="ignored" />
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Wiederkehrende Rechnung (Abo)">
        <GalleryRow label="Alle drei">
          <StatusBadge status="subscriptionActive" />
          <StatusBadge status="subscriptionPaused" />
          <StatusBadge status="subscriptionEnded" />
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Rolle eines Mitglieds">
        <GalleryRow label="Alle vier">
          <StatusBadge status="roleOwner" />
          <StatusBadge status="roleStaff" />
          <StatusBadge status="roleReadOnly" />
          <StatusBadge status="invited" />
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Vorschlags-Sicherheit">
        <GalleryRow label="Mit Rahmen (Karte)">
          <StatusBadge status="certain" />
          <StatusBadge status="likely" />
        </GalleryRow>
        <GalleryRow label="Ohne Rahmen (Tabelle) · variant plain">
          <StatusBadge status="certain" variant="plain" />
          <StatusBadge status="likely" variant="plain" />
          <StatusBadge status="amountDiffers" />
          <StatusBadge status="noReceipt" />
        </GalleryRow>
      </GallerySection>
      <GallerySection title="Töne und Zähler">
        <GalleryRow label="tone">
          <Badge tone="neutral" icon={CircleDashed}>
            neutral
          </Badge>
          <Badge tone="positive" icon={Circle}>
            positiv
          </Badge>
          <Badge tone="warning" icon={Circle}>
            Warnung
          </Badge>
          <Badge tone="critical" icon={Circle}>
            kritisch
          </Badge>
          <Badge tone="accent" icon={Circle}>
            Akzent
          </Badge>
          <Badge tone="muted" icon={Circle}>
            gedämpft
          </Badge>
          <Badge tone="strong" icon={Lock}>
            stark
          </Badge>
        </GalleryRow>
        <GalleryRow label="Zähler · variant count">
          <Badge variant="count" aria-label="8 offen">
            8
          </Badge>
          <Badge variant="count" tone="critical" aria-label="1 überfällig">
            1
          </Badge>
          <Badge variant="count" aria-label="142 Rechnungen">
            142
          </Badge>
        </GalleryRow>
        <GalleryRow label="Auf gewählter Zeile">
          <GalleryPanel surface="selected">
            <StatusBadge status="open" />
            <StatusBadge status="overdue" />
          </GalleryPanel>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Badge',
  summary: 'Zustand als Symbol + Wort · Töne · Zähler · ohne Rahmen · feste Status-Zuordnung',
  Gallery,
});
