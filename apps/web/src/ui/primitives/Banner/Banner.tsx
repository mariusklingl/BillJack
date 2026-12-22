import { cva } from 'class-variance-authority';
import { CircleAlert, Info, Lock, TriangleAlert, X } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { IconButton } from '../Button/index.ts';
import { Icon } from '../Icon/index.ts';

const TONE_ICON = {
  info: Info,
  warning: TriangleAlert,
  critical: CircleAlert,
  locked: Lock,
} as const;
const TONE_WORD = {
  info: 'bannerInfo',
  warning: 'bannerWarning',
  critical: 'bannerCritical',
  locked: 'bannerLocked',
} as const;

const bannerVariants = cva(
  'flex items-start border-hairline bg-surface-raised text-body text-default',
  {
    variants: {
      tone: {
        info: 'border-status-info-line',
        warning: 'border-status-warning-line',
        critical: 'border-status-critical-line',
        locked: 'border-line-strong',
      },
      variant: {
        box: 'gap-3 rounded-panel px-4 py-3',
        // Across the whole main area, above the page header; the side padding lines the text up
        // with the content.
        page: 'gap-3 rounded-none border-0 border-b-hairline px-9 py-2.5',
        inline: 'gap-2.5 rounded-panel px-3 py-2.5',
      },
    },
    defaultVariants: { tone: 'info', variant: 'box' },
  },
);

const ICON_TONE = {
  info: 'text-status-info',
  warning: 'text-status-warning',
  critical: 'text-status-critical',
  locked: 'text-default',
} as const;

export type BannerProps = Omit<ComponentProps<'div'>, 'title' | 'role'> & {
  tone?: 'info' | 'warning' | 'critical' | 'locked';
  /** `box` in the page flow, `page` above the page header, `inline` in a card, dialog or sheet. */
  variant?: 'box' | 'page' | 'inline';
  /** A short sentence with the state and its number. */
  title: string;
  /** One to two buttons `sm` (`secondary`; in `inline` also `quiet`). */
  action?: ReactNode;
  /** Set = dismissible. `critical` and `locked` stay until the state is solved: do not set it there. */
  onDismiss?: () => void;
};

/**
 * A state that lasts longer than a moment. `critical` is an alert (announced at once); the others
 * are status. The tone is also a word for screen readers, never only a colour.
 */
export function Banner({
  tone = 'info',
  variant = 'box',
  title,
  action,
  onDismiss,
  className,
  children,
  ...rest
}: BannerProps) {
  const page = variant === 'page';
  const inline = variant === 'inline';
  return (
    <div
      {...rest}
      role={tone === 'critical' ? 'alert' : 'status'}
      className={cn(bannerVariants({ tone, variant }), className)}
    >
      <Icon
        icon={TONE_ICON[tone]}
        size={inline ? 'md' : 'lg'}
        className={cn('flex-none', inline ? 'mt-0.5' : 'mt-0', ICON_TONE[tone])}
      />
      <div
        className={cn(
          'flex min-w-0 flex-1 gap-0.5',
          page ? 'flex-row flex-wrap items-baseline gap-x-2' : 'flex-col',
        )}
      >
        <p className="m-0 font-semibold">
          <span className="sr-only">{uiText(TONE_WORD[tone])}: </span>
          {title}
        </p>
        {children ? (
          <p className="m-0 text-muted [&_strong]:font-semibold [&_strong]:text-default">
            {children}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="flex flex-wrap items-center gap-2 self-center">{action}</div>
      ) : null}
      {onDismiss ? (
        <IconButton
          variant="quiet"
          size="sm"
          icon={X}
          label={uiText('bannerDismiss')}
          onClick={onDismiss}
          className="-my-1.5 -me-2 self-start"
        />
      ) : null}
    </div>
  );
}
