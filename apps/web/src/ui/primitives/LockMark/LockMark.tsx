import { cva } from 'class-variance-authority';
import { Lock } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../../lib/cn.ts';
import { Badge } from '../Badge/index.ts';
import { Icon } from '../Icon/index.ts';
import { Tooltip } from '../Tooltip/index.ts';
import { lockMarkText } from './LockMark.messages.ts';

// The lock for what is final (R-RE-04, R-EUR-07, R-ZUO-08). One symbol, five places. The colour is
// always neutral: final is right, not dangerous.
// Measures: components/LockMark/styles.css – icon size-icon-sm, gap space-1-5 (document:
// space-2 / space-1), text-meta in text-muted; period: semibold in text; field: space-1-5 above.

const lockMarkVariants = cva('inline-flex items-center gap-1.5 text-meta text-muted', {
  variants: {
    variant: {
      document: 'flex-wrap gap-x-2 gap-y-1',
      icon: 'gap-0 align-middle',
      field: 'mt-1.5 items-start',
      period: 'font-semibold text-default',
      // Only the lock with a text next to it ("… – Zuordnung lösen ist hier nicht möglich.").
      inline: '',
    },
  },
  defaultVariants: { variant: 'icon' },
});

type LockMarkBase = Omit<ComponentProps<'span'>, 'children'>;

export type LockMarkProps = LockMarkBase &
  (
    | {
        /** Document header: badge "Festgeschrieben" and a line with date and way. */
        variant: 'document';
        label?: string;
        /** "am 02.06.2027 · ändern nur per Rechnungskorrektur". */
        meta?: string;
      }
    | {
        /** Table row: only the lock, with an accessible name. */
        variant?: 'icon';
        /** Accessible name; default "festgeschrieben" ("abgeschlossen" for a period). */
        label?: string;
        /** Date for the hover text ("Festgeschrieben am 02.06.2027"). The trigger gets focus. */
        tooltip?: string;
      }
    | {
        /** Sentence under a read-only field; connect it with `aria-describedby`. */
        variant: 'field' | 'period' | 'inline';
        /** The sentence or the period ("Mai 2027 abgeschlossen"). */
        label: string;
      }
  );

/** Marks what is final. Says why and what to do instead – at the field and at the period. */
export function LockMark(props: LockMarkProps) {
  switch (props.variant) {
    case 'document': {
      const { variant, label, meta, className, ...span } = props;
      return (
        <span {...span} className={cn(lockMarkVariants({ variant }), className)}>
          <Badge tone="strong" icon={Lock}>
            {label ?? lockMarkText('document')}
          </Badge>
          {meta ? <span className="text-muted">{meta}</span> : null}
        </span>
      );
    }
    case 'field':
    case 'period':
    case 'inline': {
      const { variant, label, className, ...span } = props;
      return (
        <span {...span} className={cn(lockMarkVariants({ variant }), className)}>
          <Icon
            icon={Lock}
            size="sm"
            className={cn(
              'flex-none text-muted',
              variant === 'field' && 'mt-0.5',
              variant === 'period' && 'text-default',
            )}
          />
          {label}
        </span>
      );
    }
    default: {
      const { variant, label, tooltip, className, ...span } = props;
      const mark = (
        <span {...span} className={cn(lockMarkVariants({ variant }), className)}>
          <Icon
            icon={Lock}
            size="sm"
            label={label ?? lockMarkText('icon')}
            className="text-muted"
          />
        </span>
      );
      if (!tooltip) return mark;
      return (
        <Tooltip content={tooltip} side="top">
          <span
            // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the tooltip needs a focusable trigger
            tabIndex={0}
            className="inline-flex rounded-badge"
          >
            {mark}
          </span>
        </Tooltip>
      );
    }
  }
}
