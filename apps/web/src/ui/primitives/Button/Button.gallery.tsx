import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Ellipsis,
  Eye,
  FileText,
  Lock,
  Plus,
  Send,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  defineGallery,
  forced,
  GalleryMatrix,
  GalleryRow,
  GallerySection,
} from '../../gallery/index.ts';
import { Button, IconButton, ToggleButton, type ButtonProps } from './Button.tsx';
import { ButtonSplit } from './ButtonSplit.tsx';
import { useState } from 'react';

const VARIANTS = ['primary', 'secondary', 'quiet', 'critical', 'link'] as const;
const STATES = ['normal', 'hover', 'Fokus', 'aktiv (gedrückt)', 'deaktiviert', 'lädt'] as const;

const SAMPLE: Record<(typeof VARIANTS)[number], { text: string; shortcut?: string }> = {
  primary: { text: 'Zuordnen', shortcut: '↵' },
  secondary: { text: 'Ablehnen' },
  quiet: { text: 'Beleg hochladen', shortcut: 'B' },
  critical: { text: 'Stornieren' },
  link: { text: 'Anschrift bearbeiten' },
};

function stateProps(
  state: (typeof STATES)[number],
): Partial<ButtonProps> | ReturnType<typeof forced> {
  switch (state) {
    case 'hover':
      return forced('hover');
    case 'Fokus':
      return forced('focus');
    case 'aktiv (gedrückt)':
      return forced('active');
    case 'deaktiviert':
      return { disabled: true };
    case 'lädt':
      return { loading: true };
    default:
      return {};
  }
}

function FavouriteToggle({ size, label }: { size?: 'sm' | 'md'; label?: string }) {
  const [pressed, setPressed] = useState(false);
  return (
    <ToggleButton
      pressed={pressed}
      onPressedChange={setPressed}
      icon={Star}
      size={size}
      label={pressed ? 'Bewirtung aus den Favoriten nehmen' : 'Bewirtung als Favorit merken'}
    >
      {label}
    </ToggleButton>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Varianten">
        <GalleryRow label="Primär – eine je Screen">
          <Button variant="primary" icon={Lock} shortcut="⌘↵">
            Festschreiben
          </Button>
          <Button variant="primary" icon={Plus} shortcut="N">
            Rechnung schreiben
          </Button>
        </GalleryRow>
        <GalleryRow label="Sekundär">
          <Button icon={Eye}>Vorschau als PDF</Button>
          <Button icon={Upload} shortcut="U">
            Beleg hochladen
          </Button>
        </GalleryRow>
        <GalleryRow label="Dezent – nur Text">
          <Button variant="quiet" icon={Plus}>
            Position hinzufügen
          </Button>
          <Button variant="quiet" shortcut="I">
            Ignorieren
          </Button>
        </GalleryRow>
        <GalleryRow label="Kritisch">
          <Button variant="critical" icon={X}>
            Stornieren
          </Button>
          <Button variant="critical" icon={Trash2}>
            Entwurf löschen
          </Button>
        </GalleryRow>
        <GalleryRow label="Als Link">
          <Button variant="link">
            Anschrift bearbeiten
            <ChevronRight className="size-icon-sm" aria-hidden="true" />
          </Button>
          <Button variant="link">Textvorlage wechseln</Button>
          <Button asChild>
            <a href="#rechnungen">Zur Rechnungsliste</a>
          </Button>
          <span className="text-meta text-muted">↑ &lt;a&gt; mit Button-Aussehen (asChild)</span>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Zustände">
        <GalleryMatrix
          rows={VARIANTS}
          states={STATES}
          render={(row, state) => {
            const sample = SAMPLE[row];
            if (row === 'link' && state === 'lädt') return null;
            return (
              <Button
                variant={row}
                shortcut={sample.shortcut}
                {...stateProps(state as (typeof STATES)[number])}
              >
                {sample.text}
              </Button>
            );
          }}
        />
      </GallerySection>

      <GallerySection title="Größen, nur Symbol, Kürzel">
        <GalleryRow label="md 36 · sm 32">
          <Button>Zuordnen</Button>
          <Button size="sm">Zuordnen</Button>
          <Button size="sm" variant="primary" shortcut="↵">
            Buchen
          </Button>
          <Button size="sm" variant="quiet">
            Alle anzeigen
          </Button>
        </GalleryRow>
        <GalleryRow label="Nur Symbol (aria-label)">
          <IconButton icon={Trash2} label="Position entfernen" />
          <IconButton icon={Trash2} label="Position entfernen" size="sm" />
          <IconButton icon={Ellipsis} label="Weitere Aktionen" size="sm" variant="quiet" />
          <IconButton icon={ArrowDown} label="Nächste Bewegung (J)" size="sm" shortcut="J" />
          <IconButton icon={ArrowUp} label="Vorige Bewegung (K)" size="sm" shortcut="K" />
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Geteilt – Hauptaktion + Aufklappmenü">
        <GalleryRow label="Primär geteilt">
          <ButtonSplit>
            <ButtonSplit.Main variant="primary" icon={Send} shortcut="⌘↵">
              Senden
            </ButtonSplit.Main>
            <ButtonSplit.Trigger variant="primary" label="Weitere Versandarten" />
          </ButtonSplit>
          <span className="text-meta text-muted">
            Menü: „Als PDF herunterladen“, „Per Post markieren“
          </span>
        </GalleryRow>
        <GalleryRow label="Sekundär geteilt · Fokus rechts">
          <ButtonSplit>
            <ButtonSplit.Main icon={FileText}>Korrektur anlegen</ButtonSplit.Main>
            <ButtonSplit.Trigger label="Weitere Aktionen" {...forced('focus')} />
          </ButtonSplit>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Umschalter – ToggleButton (aria-pressed)">
        <GalleryRow label="Nur Symbol sm · aus / an">
          <FavouriteToggle size="sm" />
          <ToggleButton
            pressed
            onPressedChange={() => {}}
            icon={Star}
            size="sm"
            label="Software, Abos & Lizenzen aus den Favoriten nehmen"
          />
        </GalleryRow>
        <GalleryRow label="Zustände (aus)">
          <ToggleButton
            pressed={false}
            onPressedChange={() => {}}
            icon={Star}
            label="Favorit, hover"
            {...forced('hover')}
          />
          <ToggleButton
            pressed={false}
            onPressedChange={() => {}}
            icon={Star}
            label="Favorit, Fokus"
            {...forced('focus')}
          />
          <ToggleButton
            pressed={false}
            onPressedChange={() => {}}
            icon={Star}
            label="Favorit, deaktiviert"
            disabled
          />
        </GalleryRow>
        <GalleryRow label="Mit Wort (md)">
          <FavouriteToggle label="Favorit" />
          <ToggleButton
            pressed
            onPressedChange={() => {}}
            icon={Star}
            label="Favorit aus den Favoriten nehmen"
          >
            Favorit
          </ToggleButton>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Button',
  summary:
    'primär · sekundär · dezent · kritisch · Link · Umschalter · md/sm · Symbol · Kürzel · geteilt',
  Gallery,
});
