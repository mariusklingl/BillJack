import { cva } from 'class-variance-authority';
import { Circle, CircleCheck, CircleDashed } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';
import { stepsText } from './Steps.messages.ts';

// Measures: components/Steps/styles.css – gap space-6 (wrap space-2), icon size-icon-sm and
// space-1-5 to the text, text-body, hairline `line` under the row with space-3 distance.
// The steps are no tabs: only finished steps may be links (back), coming ones never.

export type StepState = 'done' | 'current' | 'todo';

export type StepItem = {
  /** One or two words; the number is part of it ("2 Vorschau"). */
  label: string;
  state: StepState;
  /** Only for a finished step: where "back" goes. */
  href?: string;
};

const stepsVariants = cva(
  'm-0 flex list-none flex-wrap gap-x-6 gap-y-2 border-b-hairline border-line p-0 pb-3',
  {
    variants: {
      // `narrow`: compact only below size-breakpoint-narrow, the full row above it.
      compact: {
        false: '',
        true: 'items-baseline gap-2',
        narrow: 'max-narrow:items-baseline max-narrow:gap-2',
      },
    },
    defaultVariants: { compact: false },
  },
);

const itemVariants = cva('inline-flex items-center gap-1.5 text-body whitespace-nowrap', {
  variants: {
    state: {
      done: 'font-regular text-muted',
      current: 'font-semibold text-default',
      todo: 'font-regular text-hint',
    },
  },
});

const ICONS: Record<StepState, IconComponent> = {
  done: CircleCheck,
  current: Circle,
  todo: CircleDashed,
};

const ICON_TONE: Record<StepState, string> = {
  done: 'text-status-positive',
  current: 'text-accent-text',
  todo: 'text-hint',
};

export type StepsProps = Omit<ComponentProps<'ol'>, 'children'> & {
  /** Exactly one `current`. */
  items: readonly StepItem[];
  /** Only the current step and "Schritt 2 von 4". `narrow`: only below 768 px. */
  compact?: boolean | 'narrow';
};

/** Where one stands in a flow of three to five steps (import, set-up, year closing). */
export function Steps({ items, compact = false, className, ...rest }: StepsProps) {
  const currentIndex = items.findIndex((item) => item.state === 'current');
  const hideOthers = compact === true ? 'hidden' : compact === 'narrow' ? 'max-narrow:hidden' : '';
  return (
    <ol
      aria-label={stepsText('steps')}
      {...rest}
      className={cn(stepsVariants({ compact }), className)}
    >
      {items.map((item) => {
        const current = item.state === 'current';
        return (
          <li
            key={item.label}
            aria-current={current ? 'step' : undefined}
            className={cn(itemVariants({ state: item.state }), !current && hideOthers)}
          >
            <Icon
              icon={ICONS[item.state]}
              size="sm"
              className={cn('flex-none', ICON_TONE[item.state])}
            />
            {item.state === 'done' && item.href ? (
              <a
                href={item.href}
                className="rounded-badge text-inherit no-underline hover:text-default hover:underline hover:decoration-1 hover:underline-offset-2"
              >
                {item.label}
              </a>
            ) : (
              <span>{item.label}</span>
            )}
            {item.state === 'done' ? <span className="sr-only"> ({stepsText('done')})</span> : null}
          </li>
        );
      })}
      {compact !== false ? (
        <li
          aria-hidden="true"
          className={cn('text-meta text-muted', compact === 'narrow' && 'narrow:hidden')}
        >
          {stepsText('count', { current: currentIndex + 1, total: items.length })}
        </li>
      ) : null}
    </ol>
  );
}
