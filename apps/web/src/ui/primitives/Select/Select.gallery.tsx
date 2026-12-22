import { Banknote, Check, Landmark, Wallet } from 'lucide-react';
import {
  defineGallery,
  forced,
  GalleryRow,
  GallerySection,
  GallerySlot,
} from '../../gallery/index.ts';
import { cn } from '../../lib/cn.ts';
import {
  listGroupTitle,
  listItem,
  listItemLabel,
  listItemMeta,
  listSeparator,
  listSurface,
} from '../../lib/listbox.ts';
import { Icon } from '../Icon/index.ts';
import { FormField } from '../FormField/index.ts';
import { Select, type SelectOption } from './Select.tsx';

const TERMS: readonly SelectOption[] = [
  { value: '7', label: '7 Tage' },
  { value: '14', label: '14 Tage' },
  { value: '30', label: '30 Tage' },
  { value: 'now', label: 'Sofort fällig', disabled: true, meta: 'nur bei Vorkasse' },
];

const ACCOUNTS: readonly SelectOption[] = [
  { value: 'bank', label: 'Geschäftskonto', icon: Landmark },
  { value: 'cash', label: 'Barkasse', icon: Banknote },
  { value: 'private', label: 'Privatentnahme', icon: Wallet },
];

/** A list drawn statically (the real one floats above the page in `z-popover`). */
function StaticList({
  items,
  highlighted,
  selected,
  hovered,
}: {
  items: readonly SelectOption[];
  highlighted?: string;
  selected?: string;
  hovered?: string;
}) {
  return (
    <div className={cn(listSurface, 'static w-menu-min')}>
      <ul role="listbox" aria-label="Zahlungsziel" className="m-0 flex list-none flex-col p-0">
        {items.map((item) => (
          <li
            key={item.value}
            role="option"
            aria-selected={item.value === selected}
            aria-disabled={item.disabled}
            data-highlighted={item.value === highlighted ? '' : undefined}
            data-disabled={item.disabled ? '' : undefined}
            className={cn(listItem, item.value === hovered && 'bg-surface-hover')}
          >
            {item.icon ? <Icon icon={item.icon} className="text-muted" /> : null}
            <span className={listItemLabel}>{item.label}</span>
            {item.meta ? <span className={listItemMeta}>{item.meta}</span> : null}
            {item.value === selected ? (
              <Icon icon={Check} className="ms-auto flex-none text-accent-text" />
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Gallery() {
  return (
    <>
      <GallerySection title="Auslöser – Zustände (md, 36)">
        <GalleryRow label="Leer (Platzhalter)">
          <GallerySlot>
            <Select aria-label="Konto" options={ACCOUNTS} placeholder="Konto wählen" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Gewählt">
          <GallerySlot>
            <Select aria-label="Zahlungsziel" options={TERMS} defaultValue="14" />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Hover">
          <GallerySlot>
            <Select
              aria-label="Zahlungsziel"
              options={TERMS}
              defaultValue="14"
              {...forced('hover')}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fokus">
          <GallerySlot>
            <Select
              aria-label="Zahlungsziel"
              options={TERMS}
              defaultValue="14"
              {...forced('focus')}
            />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Fehler">
          <GallerySlot>
            <FormField label="Konto" error="Wähle das Konto, von dem bezahlt wurde.">
              <Select options={ACCOUNTS} placeholder="Konto wählen" />
            </FormField>
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Deaktiviert">
          <GallerySlot>
            <Select aria-label="Zahlungsziel" options={TERMS} defaultValue="14" disabled />
          </GallerySlot>
        </GalleryRow>
        <GalleryRow label="Klein (sm, 32) mit Symbol">
          <GallerySlot>
            <Select
              aria-label="Konto"
              size="sm"
              icon={Landmark}
              options={ACCOUNTS}
              defaultValue="bank"
            />
          </GallerySlot>
        </GalleryRow>
      </GallerySection>

      <GallerySection title="Geöffnet – Liste (statisch gezeigt)">
        <GalleryRow label="Einfach · gewählt „14 Tage“ · „30 Tage“ per Tastatur aktiv · Hover „7 Tage“ · deaktiviert">
          <StaticList items={TERMS} selected="14" highlighted="30" hovered="7" />
        </GalleryRow>
        <GalleryRow label="Mit Symbolen (Konto)">
          <StaticList items={ACCOUNTS} selected="bank" />
        </GalleryRow>
        <GalleryRow label="Mit Gruppen (Einheit)">
          <div className={cn(listSurface, 'static w-menu-min')}>
            <div role="group" aria-label="Zeit">
              <div className={listGroupTitle}>Zeit</div>
              <div className={listItem}>Stunde</div>
              <div className={listItem}>Tag</div>
            </div>
            <div className={listSeparator} role="separator" />
            <div role="group" aria-label="Menge">
              <div className={listGroupTitle}>Menge</div>
              <div className={listItem}>Stück</div>
              <div className={listItem}>Pauschale</div>
            </div>
          </div>
        </GalleryRow>
      </GallerySection>
    </>
  );
}

export const gallery = defineGallery({
  name: 'Select',
  summary:
    'Auslöser wie Input · Liste als Aufklappfläche · gewählt, per Tastatur aktiv, deaktiviert · Symbole, Gruppen, Trenner',
  Gallery,
});
