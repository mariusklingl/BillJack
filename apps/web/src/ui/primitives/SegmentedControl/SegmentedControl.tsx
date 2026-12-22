import { ToggleGroup } from 'radix-ui';
import { useState } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';
import { Tooltip } from '../Tooltip/index.ts';

export type SegmentItem = {
  value: string;
  /** One word, same word class as the others: "Monat · Quartal · Jahr". */
  label: string;
  icon?: IconComponent;
  disabled?: boolean;
  /** Shown as tooltip on a disabled segment. */
  disabledReason?: string;
  /** Gallery only: shows a state statically (see ui/states.css). */
  'data-force'?: string;
};

export type SegmentedControlProps = {
  /** Two to four segments. */
  items: readonly SegmentItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Name of the group ("Zeitraum"). */
  'aria-label': string;
  className?: string;
};

/**
 * Changes the version of the data already shown (period, view), never the content: no counts,
 * at most four segments. Radix ToggleGroup, one value always kept; one tab stop, ←/→ move.
 */
export function SegmentedControl({
  items,
  value,
  defaultValue,
  onValueChange,
  className,
  'aria-label': ariaLabel,
}: SegmentedControlProps) {
  const [inner, setInner] = useState(defaultValue ?? items[0]?.value ?? '');
  const current = value ?? inner;
  return (
    <ToggleGroup.Root
      type="single"
      value={current}
      aria-label={ariaLabel}
      onValueChange={(next) => {
        if (next === '') return; // the chosen segment stays chosen
        setInner(next);
        onValueChange?.(next);
      }}
      className={cn(
        'inline-flex max-w-full overflow-hidden rounded-control border-hairline border-line-strong bg-surface-raised',
        className,
      )}
    >
      {items.map((item, index) => {
        const segment = (
          <ToggleGroup.Item
            key={item.value}
            value={item.value}
            aria-disabled={item.disabled || undefined}
            data-force={item['data-force']}
            onClick={(event) => {
              if (item.disabled) event.preventDefault();
            }}
            className={cn(
              // A long label wraps inside its segment (flex-auto: the segments share a narrow row).
              'text-meta inline-flex min-h-nav-subitem min-w-0 flex-auto cursor-pointer items-center justify-center gap-1.5 bg-surface-raised px-3 py-1 text-center text-muted',
              'transition-colors duration-hover ease-move hover:bg-surface-hover hover:text-default',
              'focus-visible:focus-ring focus-visible:relative focus-visible:z-10 data-[force~=focus]:focus-ring',
              'data-[state=on]:bg-surface-selected data-[state=on]:font-semibold data-[state=on]:text-accent-text',
              item.disabled &&
                'cursor-not-allowed text-disabled hover:bg-surface-raised hover:text-disabled',
              index > 0 && 'border-s-hairline border-line-strong',
            )}
          >
            {item.icon ? <Icon icon={item.icon} size="sm" /> : null}
            {item.label}
          </ToggleGroup.Item>
        );
        return item.disabled && item.disabledReason ? (
          <Tooltip key={item.value} content={item.disabledReason}>
            {segment}
          </Tooltip>
        ) : (
          segment
        );
      })}
    </ToggleGroup.Root>
  );
}
