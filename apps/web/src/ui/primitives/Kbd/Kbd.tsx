import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { uiText } from '../../i18n/de.ts';

// Shortcut mark: 20 px high, hairline border, 12/16 semibold (components/Kbd/README.md).
// THEME-GAP: the design pads 5 px (= space-1-5 − border-hairline); the scale has no 5 px step,
// so px-1.5 (6 px) is used and the mark is 2 px wider for keys with more than one character.
const kbdVariants = cva(
  [
    'rounded-kbd border-hairline text-kbd inline-flex h-kbd min-w-kbd items-center justify-center gap-0.5',
    'px-1.5 align-middle font-sans whitespace-nowrap not-italic',
  ],
  {
    variants: {
      tone: {
        default: 'border-line-strong text-muted',
        'on-accent': 'border-line-on-accent text-on-accent',
      },
      disabled: { true: 'border-line text-disabled', false: '' },
    },
    defaultVariants: { tone: 'default', disabled: false },
  },
);

export type KbdProps = Omit<ComponentProps<'kbd'>, 'disabled'> & VariantProps<typeof kbdVariants>;

/** A keyboard shortcut as a small framed mark: `N`, `↵`, `⌘↵`. A combination is one mark. */
export function Kbd({ tone, disabled, className, ...rest }: KbdProps) {
  return <kbd {...rest} className={cn(kbdVariants({ tone, disabled }), className)} />;
}

export type KbdGroupProps = Omit<ComponentProps<'span'>, 'children'> & {
  /** One mark per key. */
  keys: readonly string[];
  /** `alternatives` (J K) or `sequence` (G, then R – the word "dann" stands between). */
  mode?: 'alternatives' | 'sequence';
};

/** Several marks next to each other: alternatives or a sequence. */
export function KbdGroup({ keys, mode = 'alternatives', className, ...rest }: KbdGroupProps) {
  const sequence = mode === 'sequence';
  const label = sequence ? keys.join(`, ${uiText('then')} `) : undefined;
  return (
    <span
      role={sequence ? 'group' : undefined}
      aria-label={label}
      {...rest}
      className={cn('text-meta text-hint inline-flex items-center gap-1', className)}
    >
      {keys.map((key, index) => (
        <span key={`${key}-${String(index)}`} className="inline-flex items-center gap-1">
          {sequence && index > 0 ? <span aria-hidden="true">{uiText('then')}</span> : null}
          <Kbd aria-hidden={sequence ? true : undefined}>{key}</Kbd>
        </span>
      ))}
    </span>
  );
}
