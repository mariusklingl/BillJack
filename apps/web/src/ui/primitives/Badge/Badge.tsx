import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';

// A state as symbol + word in a calm outline, never only colour, never filled.
// Measures: components/Badge/styles.css – height 22, radius 2, text-badge, hairline border.
// THEME-GAP: the design pads 5 px in front and 7 px behind and spaces icon and word 5 px
// (space-1-5/space-2 minus the hairline). The scale has no 5 px / 7 px step, so ps-1.5, pe-2
// and gap-1.5 (6 / 8 / 6 px) are used: an outlined badge is 2 px wider than in the design.
export const badgeVariants = cva(
  [
    'inline-flex items-center gap-1.5 align-middle whitespace-nowrap',
    'h-badge ps-1.5 pe-2 border-hairline border-line-strong rounded-badge bg-transparent',
    'text-badge',
  ],
  {
    variants: {
      tone: {
        neutral: 'text-status-neutral',
        positive: 'text-status-positive',
        warning: 'text-status-warning',
        critical: 'text-status-critical',
        accent: 'text-status-info',
        muted: 'text-status-muted',
        strong: 'text-default',
      },
      variant: {
        outline: '',
        // Without frame: dense table columns and queues.
        plain: 'h-auto gap-1.5 border-0 p-0 text-meta-strong',
        // Only a number, centred, at least square.
        count: 'min-w-badge justify-center px-1.5 tabular-nums',
      },
    },
    defaultVariants: { tone: 'neutral', variant: 'outline' },
  },
);

export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>['tone']>;

export type BadgeProps = ComponentProps<'span'> &
  VariantProps<typeof badgeVariants> & {
    /** Icon (14 px). Required except for `variant="count"`. */
    icon?: IconComponent;
    /** The word. A counter needs an `aria-label` that says what it counts ("8 offen"). */
    children: ReactNode;
  };

/** A state as symbol + word. Use StatusBadge for the fixed statuses of the product. */
export function Badge({ tone, variant, icon, className, children, ...rest }: BadgeProps) {
  return (
    <span {...rest} className={cn(badgeVariants({ tone, variant }), className)}>
      {icon && variant !== 'count' ? <Icon icon={icon} size="sm" /> : null}
      {children}
    </span>
  );
}
