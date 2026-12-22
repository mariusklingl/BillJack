import { Check, CircleAlert, CircleSlash } from 'lucide-react';
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { formatDate } from '../../format/index.ts';
import { cn } from '../../lib/cn.ts';
import { Badge, type BadgeTone } from '../../primitives/Badge/index.ts';
import type { IconComponent } from '../../primitives/Icon/index.ts';
import { Skeleton, SkeletonStatus } from '../../primitives/Skeleton/index.ts';
import { coverageTimelineText } from './CoverageTimeline.messages.ts';

// CoverageTimeline shows which stretches of a period (a year) are covered, confirmed as empty or
// missing – a track of bars over the same facts as a table. The bars are hand-written SVG, no
// chart library, and `aria-hidden`; the table is the accessible version and carries the actions.
// Colour never means alone: every row names its kind in words with a symbol, confirmed stretches
// are hatched and gaps are outlined. The block knows nothing of banks: the caller says what a
// stretch is.

export type CoverageSegmentKind = 'covered' | 'confirmed' | 'gap';

export type CoverageSegment = {
  /** Stable, for the row. */
  key: string;
  kind: CoverageSegmentKind;
  /** First and last day (`YYYY-MM-DD`), both included. */
  from: string;
  to: string;
};

export type CoverageTimelineProps = Omit<ComponentProps<'figure'>, 'title' | 'children'> & {
  title: string;
  /** The period in words ("Geschäftskonto · 2027"). */
  meta?: string;
  /** The shown window (first and last day, both included); stretches are cut to it. */
  from: string;
  to: string;
  segments: readonly CoverageSegment[];
  /** Draws a line for this day. */
  today?: string;
  state?: 'ready' | 'loading' | 'empty';
  emptyText?: string;
  /** The last column of a row, for example the buttons of a gap. */
  renderActions?: (segment: CoverageSegment) => ReactNode;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** Room one month label needs on the track (the longest, "MÄR", plus air), in pixels. */
const LABEL_PX = 40;

/** Every how-manieth month label fits on a track of this width; 1 while the width is unknown. */
function labelStep(trackPx: number, labels: number): number {
  if (trackPx <= 0 || labels <= 1) return 1;
  const room = trackPx / labels;
  return Math.max(1, Math.ceil(LABEL_PX / room));
}

function dayNumber(date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return Math.round(Date.UTC(year, month - 1, day) / DAY_MS);
}

const KIND: Record<CoverageSegmentKind, { tone: BadgeTone; icon: IconComponent }> = {
  covered: { tone: 'positive', icon: Check },
  confirmed: { tone: 'neutral', icon: CircleSlash },
  gap: { tone: 'warning', icon: CircleAlert },
};

const kindLabel = (kind: CoverageSegmentKind): string =>
  coverageTimelineText(
    kind === 'covered' ? 'kindCovered' : kind === 'confirmed' ? 'kindConfirmed' : 'kindGap',
  );

/** A segment cut to the window; `null` when it lies outside. */
function clip(segment: CoverageSegment, from: string, to: string): CoverageSegment | null {
  if (segment.to < from || segment.from > to) return null;
  return {
    ...segment,
    from: segment.from < from ? from : segment.from,
    to: segment.to > to ? to : segment.to,
  };
}

export function CoverageTimeline({
  title,
  meta,
  from,
  to,
  segments,
  today,
  state = 'ready',
  emptyText,
  renderActions,
  className,
  ...rest
}: CoverageTimelineProps) {
  const uid = useId();
  const labelRow = useRef<HTMLDivElement>(null);
  const [trackPx, setTrackPx] = useState(0);
  useLayoutEffect(() => {
    const node = labelRow.current;
    if (!node) return;
    const measure = () => {
      setTrackPx(node.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  const loading = state === 'loading';
  const start = dayNumber(from);
  const total = Math.max(1, dayNumber(to) - start + 1);
  const percent = (days: number): number => (days / total) * 100;
  const visible = segments
    .flatMap((segment) => clip(segment, from, to) ?? [])
    .toSorted((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : a.key < b.key ? -1 : 1));
  const days = (segment: CoverageSegment): number =>
    dayNumber(segment.to) - dayNumber(segment.from) + 1;
  const monthNames = coverageTimelineText('months').split(',');
  // The first day of every month inside the window, with its label.
  const ticks: { key: string; at: number; label: string }[] = [];
  for (let day = start; day < start + total; day += 1) {
    const date = new Date(day * DAY_MS);
    if (date.getUTCDate() === 1 || day === start) {
      ticks.push({
        key: String(day),
        at: percent(day - start),
        label: monthNames[date.getUTCMonth()] ?? '',
      });
    }
  }
  const step = labelStep(trackPx, ticks.length);
  const todayAt =
    today !== undefined && today >= from && today <= to ? percent(dayNumber(today) - start) : null;
  const head =
    'text-caps border-b-hairline border-line-strong pb-1.5 text-start font-semibold text-hint';
  const empty = state === 'empty' || (!loading && visible.length === 0);

  return (
    <figure
      {...rest}
      aria-labelledby={`${uid}-title`}
      aria-busy={loading || undefined}
      className={cn('m-0 flex min-w-0 flex-col gap-3 text-default', className)}
    >
      <figcaption className="mb-1 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span id={`${uid}-title`} className="text-strong font-semibold">
          {title}
        </span>
        {meta ? <span className="text-meta text-muted">{meta}</span> : null}
      </figcaption>
      {loading ? (
        <SkeletonStatus>{coverageTimelineText('loading', { title })}</SkeletonStatus>
      ) : null}
      <div aria-hidden="true" className="flex min-w-0 flex-col gap-1">
        {loading ? (
          <Skeleton width="100%" />
        ) : (
          <svg role="presentation" className="h-12 w-full overflow-visible">
            <defs>
              <pattern
                id={`${uid}-hatch`}
                width="4"
                height="4"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="4"
                  strokeWidth="2"
                  className="stroke-chart-expense"
                />
              </pattern>
            </defs>
            <rect x="0" y="0" width="100%" height="100%" className="fill-surface-tray" />
            {visible
              .filter((segment) => segment.kind === 'covered')
              .map((segment) => (
                <rect
                  key={segment.key}
                  x={`${String(percent(dayNumber(segment.from) - start))}%`}
                  width={`${String(Math.max(percent(days(segment)), 0.3))}%`}
                  y="0"
                  height="100%"
                  className="fill-chart-income"
                />
              ))}
            {visible
              .filter((segment) => segment.kind === 'confirmed')
              .map((segment) => (
                <rect
                  key={segment.key}
                  x={`${String(percent(dayNumber(segment.from) - start))}%`}
                  width={`${String(Math.max(percent(days(segment)), 0.3))}%`}
                  y="0"
                  height="100%"
                  fill={`url(#${uid}-hatch)`}
                  className="stroke-chart-expense"
                />
              ))}
            {visible
              .filter((segment) => segment.kind === 'gap')
              .map((segment) => (
                <rect
                  key={segment.key}
                  x={`${String(percent(dayNumber(segment.from) - start))}%`}
                  width={`${String(Math.max(percent(days(segment)), 0.3))}%`}
                  y="0"
                  height="100%"
                  strokeWidth="2"
                  className="fill-critical-surface stroke-status-critical"
                />
              ))}
            {todayAt === null ? null : (
              <line
                x1={`${String(todayAt)}%`}
                x2={`${String(todayAt)}%`}
                y1="-4"
                y2="100%"
                className="stroke-line-total"
              />
            )}
          </svg>
        )}
        {/* Month names: only as many as fit on the track; "heute" has its own row. So no two
            labels ever lie on top of each other, at any width. */}
        <div ref={labelRow} className="min-w-0">
          <svg
            role="presentation"
            className={cn('text-caps w-full overflow-visible', todayAt === null ? 'h-4' : 'h-9')}
          >
            {ticks
              .filter((_, index) => index % step === 0)
              .map((tick) => (
                <text key={tick.key} x={`${String(tick.at)}%`} y="12" className="fill-text-muted">
                  {tick.label}
                </text>
              ))}
            {todayAt === null ? null : (
              <text
                x={`${String(todayAt)}%`}
                y="30"
                textAnchor={todayAt > 50 ? 'end' : 'start'}
                className="fill-text font-semibold"
              >
                {coverageTimelineText('today')}
              </text>
            )}
          </svg>
        </div>
      </div>
      {empty ? (
        <p className="text-body m-0 text-muted">{emptyText ?? coverageTimelineText('empty')}</p>
      ) : (
        <div className="relative min-w-0 overflow-x-auto">
          <table className="text-meta w-full border-collapse">
            <caption className="sr-only">{title}</caption>
            <thead>
              <tr>
                <th scope="col" className={head}>
                  {coverageTimelineText('colKind')}
                </th>
                <th scope="col" className={head}>
                  {coverageTimelineText('colPeriod')}
                </th>
                <th scope="col" className={cn(head, 'text-end')}>
                  {coverageTimelineText('colDays')}
                </th>
                {renderActions ? (
                  <th scope="col" className={cn(head, 'text-end')}>
                    {coverageTimelineText('colActions')}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {visible.map((segment) => {
                const { tone, icon } = KIND[segment.kind];
                return (
                  <tr key={segment.key}>
                    <th scope="row" className="border-b-hairline border-line py-2 pe-3 text-start">
                      <Badge tone={tone} icon={icon} variant="plain">
                        {kindLabel(segment.kind)}
                      </Badge>
                    </th>
                    <td className="border-b-hairline border-line py-2 pe-3 tabular-nums">
                      {coverageTimelineText('period', {
                        from: formatDate(segment.from),
                        to: formatDate(segment.to),
                      })}
                    </td>
                    <td className="border-b-hairline border-line py-2 text-end tabular-nums">
                      {coverageTimelineText('days', { count: days(segment) })}
                    </td>
                    {renderActions ? (
                      <td className="border-b-hairline border-line py-2 ps-3 text-end">
                        {renderActions(segment)}
                      </td>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  );
}
