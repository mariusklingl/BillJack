import { cva } from 'class-variance-authority';
import { CircleAlert, CircleCheck, Inbox, Search } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../../primitives/Icon/index.ts';

// What stands in place of content when there is none yet: first start with the way in, no hits
// with the way back, all done with one encouraging sentence, a load error with "Erneut laden".
// Measures: components/EmptyState/styles.css – at most size-content-text wide, the sentence at
// most size-column-primary-min; page: padding space-16 × space-6, title text-section; inline:
// padding space-8, title text-body semibold; gap space-2; icon size-icon-lg muted.

export type EmptyStateKind = 'first-run' | 'no-results' | 'done' | 'error';

const DEFAULT_ICON: Record<EmptyStateKind, IconComponent> = {
  'first-run': Inbox,
  'no-results': Search,
  done: CircleCheck,
  error: CircleAlert,
};

const frame = cva(
  'mx-auto flex w-full max-w-content-text flex-col items-center gap-2 text-center',
  {
    variants: {
      size: { page: 'px-6 py-16', inline: 'px-6 py-8' },
    },
    defaultVariants: { size: 'page' },
  },
);

const TONE: Record<EmptyStateKind, string> = {
  'first-run': 'text-muted',
  'no-results': 'text-muted',
  done: 'text-status-positive',
  error: 'text-status-critical',
};

export type EmptyStateProps = Omit<ComponentProps<'div'>, 'title' | 'children'> & {
  kind?: EmptyStateKind;
  size?: 'page' | 'inline';
  /** Default per kind: the subject of the page · magnifier · tick · exclamation mark. */
  icon?: IconComponent;
  /** One short sentence, no full stop. */
  title: string;
  /** One sentence. For `done`: the one encouraging sentence. */
  description?: string;
  /** At most two Buttons. */
  actions?: ReactNode;
  /** Heading level of the title on a page (default 2); inline uses a paragraph. */
  titleAs?: 'h2' | 'h3' | 'h4';
};

export function EmptyState({
  kind = 'first-run',
  size = 'page',
  icon,
  title,
  description,
  actions,
  titleAs: Title = 'h2',
  className,
  ...rest
}: EmptyStateProps) {
  const role = kind === 'error' ? 'alert' : kind === 'done' ? 'status' : undefined;
  const titleClass = cn(
    'm-0',
    size === 'page' ? 'text-section' : 'text-body font-semibold',
    kind === 'error' && 'text-status-critical',
  );
  return (
    <div {...rest} role={role} data-kind={kind} className={cn(frame({ size }), className)}>
      <Icon icon={icon ?? DEFAULT_ICON[kind]} size="lg" className={TONE[kind]} />
      {size === 'page' ? (
        <Title className={titleClass}>{title}</Title>
      ) : (
        <p className={titleClass}>{title}</p>
      )}
      {description ? (
        <p className="m-0 max-w-column-primary-min text-body text-muted">{description}</p>
      ) : null}
      {actions ? (
        <div className={cn('flex flex-wrap justify-center gap-2', size === 'page' && 'mt-3')}>
          {actions}
        </div>
      ) : null}
    </div>
  );
}
