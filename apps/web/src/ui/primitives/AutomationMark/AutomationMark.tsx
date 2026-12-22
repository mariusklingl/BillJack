import { cva } from 'class-variance-authority';
import { Bell, createLucideIcon, Lock, Send } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';
import { automationText } from './AutomationMark.messages.ts';

// What BillJack does by itself when a recurring invoice runs. A setting, not a state: no status
// colour. The word is always `text`, the icon `text-muted`; only "Senden" – the stage without a
// look at the mail before it goes out – carries its icon in the accent colour.
// Measures: components/AutomationMark/styles.css – sm text-meta semibold, icon 14 (stroke 2),
// gap space-1-5; md text-body, icon 16, gap space-2; the note is regular, muted, truncates.

/** A document with dashed lines: the design's "Entwurf" symbol, which Lucide has no name for. */
const FileDraft = createLucideIcon('FileDraft', [
  ['path', { d: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z', key: 'sheet' }],
  ['path', { d: 'M14 3v5h5', key: 'fold' }],
  ['path', { d: 'M9 13h6M9 17h4', strokeDasharray: '2 2', key: 'lines' }],
]);

export type AutomationMode = 'remind' | 'draft' | 'lock' | 'send';

/** `remind` → remind, `draft` → draft, `lock` → finalize, `send` → finalize_and_send (GLOSSARY). */
const ICONS: Record<AutomationMode, IconComponent> = {
  remind: Bell,
  draft: FileDraft,
  lock: Lock,
  send: Send,
};

const markVariants = cva(
  'inline-flex max-w-full items-center align-middle whitespace-nowrap text-default',
  {
    variants: {
      size: { sm: 'gap-1.5 text-meta-strong', md: 'gap-2 text-body-strong' },
    },
    defaultVariants: { size: 'sm' },
  },
);

export type AutomationMarkProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** The stage. Word and icon belong to it and cannot be changed. */
  mode: AutomationMode;
  /** After the word: "· 3 Tage vorher", "· bewusst gewählt am 03.03.2027". */
  note?: string;
  size?: 'sm' | 'md';
};

/** The automation stage of a recurring invoice as icon + word. */
export function AutomationMark({
  mode,
  note,
  size = 'sm',
  className,
  ...rest
}: AutomationMarkProps) {
  return (
    <span {...rest} className={cn(markVariants({ size }), className)}>
      <Icon
        icon={ICONS[mode]}
        size={size === 'md' ? 'md' : 'sm'}
        className={cn('flex-none', mode === 'send' ? 'text-accent-text' : 'text-muted')}
      />
      {automationText(mode)}
      {note ? (
        <span className="overflow-hidden font-regular text-ellipsis text-muted">{note}</span>
      ) : null}
    </span>
  );
}
