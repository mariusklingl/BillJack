import { cva } from 'class-variance-authority';
import {
  ArrowUp,
  Bell,
  CircleAlert,
  CircleCheck,
  CircleX,
  Lock,
  Mail,
  MailWarning,
  Pencil,
  Undo2,
  WandSparkles,
} from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { formatDate, formatRelativeDays } from '../../format/index.ts';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Icon, type IconComponent } from '../../primitives/Icon/index.ts';
import { timelineText } from './Timeline.messages.ts';

// The history of a document or contact: what happened, who did it (you, system, rule) and when,
// newest on top. Measures: components/Timeline/styles.css – mark column space-5 (compact
// space-4), gap space-3 (compact space-2.5), icon size-icon (compact size-icon-sm), connecting
// line hairline `line`, events space-5 apart (compact space-3), title text-body, detail and meta
// text-meta muted, actor semibold, separators hint.

export type TimelineKind =
  | 'created'
  | 'committed'
  | 'sent'
  | 'reminder'
  | 'payment-matched'
  | 'match-removed'
  | 'cancelled'
  | 'overdue'
  | 'send-failed'
  | 'imported'
  | 'suggestion';

type Tone = 'neutral' | 'strong' | 'warning' | 'positive' | 'muted' | 'critical';

// Fixed assignment kind → icon · tone (the word in the title carries the meaning, not the colour).
const KINDS: Record<TimelineKind, { icon: IconComponent; tone: Tone }> = {
  created: { icon: Pencil, tone: 'neutral' },
  committed: { icon: Lock, tone: 'strong' },
  sent: { icon: Mail, tone: 'neutral' },
  reminder: { icon: Bell, tone: 'warning' },
  'payment-matched': { icon: CircleCheck, tone: 'positive' },
  'match-removed': { icon: Undo2, tone: 'neutral' },
  cancelled: { icon: CircleX, tone: 'muted' },
  overdue: { icon: CircleAlert, tone: 'critical' },
  'send-failed': { icon: MailWarning, tone: 'critical' },
  imported: { icon: ArrowUp, tone: 'neutral' },
  suggestion: { icon: WandSparkles, tone: 'neutral' },
};

const TONE_CLASS: Record<Tone, string> = {
  neutral: 'text-default',
  strong: 'text-default',
  warning: 'text-status-warning',
  positive: 'text-status-positive',
  muted: 'text-muted',
  critical: 'text-status-critical',
};

export type TimelineActor = { type: 'user' | 'system' | 'rule'; label?: string };

export type TimelineItem = {
  /** Stable key (the id of the activity). */
  id: string;
  kind: TimelineKind;
  /** "Festgeschrieben als <strong>RE-2044</strong>": the subject in bold when it changes. */
  title: ReactNode;
  detail?: ReactNode;
  actor: TimelineActor;
  /** Local wall-clock time without zone: `2027-06-11T08:14`. */
  at: string;
};

const list = cva('m-0 flex list-none flex-col p-0', {
  variants: { density: { normal: 'gap-5', compact: 'gap-3' } },
  defaultVariants: { density: 'normal' },
});

export type TimelineProps = Omit<ComponentProps<'ol'>, 'children'> & {
  items: readonly TimelineItem[];
  density?: 'normal' | 'compact';
  /** Today as ISO date for "vor 3 Tagen"; default: the clock. */
  today?: string;
  /** Older events not shown: a button "6 ältere Ereignisse · anzeigen". */
  more?: { count: number; onShow: () => void };
};

function localToday(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${String(now.getFullYear())}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function actorLabel(actor: TimelineActor): string {
  if (actor.type === 'user') return timelineText('you');
  if (actor.type === 'system') return timelineText('system');
  return timelineText('rule', { label: actor.label ?? '' });
}

/** "vor 3 Tagen · 11.06.2027, 08:14"; from 30 days only the date; today "heute · 09:12". */
function timeLabel(at: string, today: string, compact: boolean): string {
  const date = at.slice(0, 10);
  const clock = at.length >= 16 ? at.slice(11, 16) : '';
  const age =
    Math.abs(Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000;
  const absolute = clock ? `${formatDate(date)}, ${clock}` : formatDate(date);
  if (date === today) return `${timelineText('today')} · ${clock || formatDate(date)}`;
  if (age >= 30) return formatDate(date);
  return `${formatRelativeDays(date, today)} · ${compact ? formatDate(date).slice(0, 6) : absolute}`;
}

export function Timeline({
  items,
  density = 'normal',
  today = localToday(),
  more,
  className,
  'aria-label': ariaLabel = timelineText('label'),
  ...rest
}: TimelineProps) {
  const compact = density === 'compact';
  return (
    <>
      <ol {...rest} aria-label={ariaLabel} className={cn(list({ density }), className)}>
        {items.map((item, index) => {
          const { icon, tone } = KINDS[item.kind];
          const last = index === items.length - 1 && !more;
          return (
            <li
              key={item.id}
              data-kind={item.kind}
              className={cn('relative flex min-w-0', compact ? 'gap-2.5' : 'gap-3')}
            >
              <span
                className={cn(
                  'relative flex flex-none justify-center',
                  compact ? 'w-4' : 'w-5',
                  TONE_CLASS[tone],
                )}
              >
                <Icon icon={icon} size={compact ? 'sm' : 'md'} />
                {last ? null : (
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute w-px bg-line',
                      compact ? 'top-5 -bottom-3' : 'top-6 -bottom-5',
                    )}
                  />
                )}
              </span>
              <div className="flex min-w-0 flex-col">
                <p className={cn('m-0 text-body', tone === 'strong' && 'text-default')}>
                  {item.title}
                </p>
                {item.detail ? <p className="m-0 text-meta text-muted">{item.detail}</p> : null}
                <p className="m-0 flex flex-wrap items-baseline gap-x-1 text-meta text-muted">
                  <span className="font-semibold">{actorLabel(item.actor)}</span>
                  <span aria-hidden="true" className="text-hint">
                    ·
                  </span>
                  <time dateTime={item.at}>{timeLabel(item.at, today, compact)}</time>
                </p>
              </div>
            </li>
          );
        })}
      </ol>
      {more ? (
        <Button variant="link" className="mt-3" onClick={more.onShow}>
          {timelineText('more', { count: more.count })}
        </Button>
      ) : null}
    </>
  );
}
