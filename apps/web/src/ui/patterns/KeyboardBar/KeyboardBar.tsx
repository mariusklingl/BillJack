import { cva } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { Kbd, KbdGroup } from '../../primitives/Kbd/index.ts';
import { keyboardBarText } from './KeyboardBar.messages.ts';

// The shortcuts that work right now, as a row of mark + word. The command registry registers
// them – the bar only shows them. Measures: components/KeyboardBar/styles.css – gap space-2 (row)
// × space-5 (column), footer × space-4; item text-meta muted, mark ↔ word space-1.5, mark ↔ mark
// space-1; footer: hairline `line` above, padding above space-3.

export type KeyboardBarItem = {
  /** One mark per key: several = alternatives (`J`/`K`); with `sequence` one after the other. */
  keys: readonly string[];
  sequence?: boolean;
  label: string;
  /** Does not fit at the moment: stays, so the bar does not jump. */
  disabled?: boolean;
};

const bar = cva('m-0 flex list-none flex-wrap gap-y-2 p-0', {
  variants: {
    variant: {
      header: 'gap-x-5',
      footer: 'gap-x-4 border-line border-t-hairline pt-3',
    },
  },
  defaultVariants: { variant: 'header' },
});

export type KeyboardBarProps = Omit<ComponentProps<'ul'>, 'children'> & {
  items: readonly KeyboardBarItem[];
  variant?: 'header' | 'footer';
  /** At the right: "Alle Kürzel ?". */
  showAll?: boolean;
  /** Opens the overview of all shortcuts; without it the entry is only shown. */
  onShowAll?: () => void;
};

export function KeyboardBar({
  items,
  variant = 'header',
  showAll = false,
  onShowAll,
  className,
  'aria-label': ariaLabel = keyboardBarText('label'),
  ...rest
}: KeyboardBarProps) {
  return (
    <ul {...rest} aria-label={ariaLabel} className={cn(bar({ variant }), className)}>
      {items.map((item) => (
        <li
          key={`${item.keys.join('+')}-${item.label}`}
          data-disabled={item.disabled || undefined}
          className={cn(
            'inline-flex items-center gap-1.5 text-meta',
            item.disabled ? 'text-hint' : 'text-muted',
          )}
        >
          {item.keys.length === 1 ? (
            <Kbd disabled={item.disabled ?? false}>{item.keys[0]}</Kbd>
          ) : (
            <KbdGroup keys={item.keys} mode={item.sequence ? 'sequence' : 'alternatives'} />
          )}
          {item.label}
        </li>
      ))}
      {showAll ? (
        <li className="ms-auto inline-flex items-center gap-1.5 text-meta text-muted">
          {onShowAll ? (
            <button
              type="button"
              onClick={onShowAll}
              className="inline-flex cursor-pointer items-center gap-1.5 rounded-control border-0 bg-transparent p-0 text-meta text-muted hover:text-default"
            >
              {keyboardBarText('all')} <Kbd>?</Kbd>
            </button>
          ) : (
            <>
              {keyboardBarText('all')} <Kbd>?</Kbd>
            </>
          )}
        </li>
      ) : null}
    </ul>
  );
}
