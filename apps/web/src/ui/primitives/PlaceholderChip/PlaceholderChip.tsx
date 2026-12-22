import { cva } from 'class-variance-authority';
import { TriangleAlert } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon } from '../Icon/index.ts';
import { placeholderText } from './PlaceholderChip.messages.ts';

// A placeholder of a text template as a small mark `{{ Fällig am }}`: the chip shows the German
// name, the key (`data-token`) is what gets saved. One notation everywhere: double curly braces.
// Measures: components/PlaceholderChip/styles.css – 20 high (text-meta line 18 + 2 × hairline),
// padding space-1, gap space-1, hairline `line-strong`, radius-badge, text-meta semibold,
// braces `hint` and regular. The editor around it (contenteditable) is not part of this block.

const chipVariants = cva(
  'inline-flex max-w-full items-center gap-1 rounded-badge border-hairline px-1 align-baseline text-meta font-semibold whitespace-nowrap select-all',
  {
    variants: {
      state: {
        resolved: 'border-line-strong text-default',
        // Not resolvable (typo, old template): warning in symbol and word, never only colour.
        unresolved: 'border-status-warning text-status-warning',
      },
      // In the editor: marked, will be deleted or replaced as a whole.
      selected: { true: 'border-accent bg-surface-selected', false: 'bg-transparent' },
    },
    defaultVariants: { state: 'resolved', selected: false },
  },
);

export type PlaceholderChipProps = Omit<ComponentProps<'span'>, 'children' | 'role'> & {
  /** The key without braces, e.g. `rechnung.faellig_am`. Stored in `data-token`. */
  token: string;
  /** The German name shown in the chip ("Fällig am"). Without it the key itself is shown. */
  label?: string;
  /** `unresolved`: the key is unknown; the chip shows the key, a warning icon and the word. */
  state?: 'resolved' | 'unresolved';
  /** Marked in the editor. */
  selected?: boolean;
};

/** A placeholder inside a text. Screen readers say "Platzhalter Fällig am", not the braces. */
export function PlaceholderChip({
  token,
  label,
  state = 'resolved',
  selected = false,
  className,
  ...rest
}: PlaceholderChipProps) {
  const unresolved = state === 'unresolved';
  const name = label ?? token;
  const brace = cn('font-regular', unresolved ? 'text-status-warning' : 'text-hint');
  return (
    <span
      contentEditable={false}
      {...rest}
      role="img"
      aria-label={placeholderText(unresolved ? 'chipUnknown' : 'chip', { label: name })}
      data-token={token}
      data-selected={selected ? '' : undefined}
      className={cn(chipVariants({ state, selected }), className)}
    >
      {unresolved ? <Icon icon={TriangleAlert} size="sm" /> : null}
      <span aria-hidden="true" className={brace}>
        {'{{'}
      </span>
      <span aria-hidden="true" className="overflow-hidden text-ellipsis">
        {name}
      </span>
      <span aria-hidden="true" className={brace}>
        {'}}'}
      </span>
      {unresolved ? (
        <span aria-hidden="true" className="font-regular">
          {placeholderText('unknown')}
        </span>
      ) : null}
    </span>
  );
}
