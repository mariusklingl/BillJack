import { cva } from 'class-variance-authority';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { Progress as RadixProgress } from 'radix-ui';
import { useId, type ComponentProps, type ReactNode } from 'react';
import { formatMoney } from '../../format/format.ts';
import { cn } from '../../lib/cn.ts';
import { Amount } from '../Amount/index.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';
import { meterPosition, type MeterState } from './meter.ts';
import { progressText } from './Progress.messages.ts';

// The design system's Progress has eight props and two forms. Here they are two blocks:
// Progress (a count with a bar: "6 von 14 erledigt") and ProgressMeter (a value against a limit).
// Measures: components/Progress/styles.css – bar 240 × 4 (meter: full width × 8), track
// `progress-track`, fill `progress-fill` (meter: accent / warning / critical), gap 8 (meter 10).

const percentOf = (value: number, max: number) =>
  max > 0 ? `${String(Math.min(100, Math.max(0, (value * 100) / max)))}%` : '0%';

// ── Progress: count ───────────────────────────────────────────────────────────────────────

const progressVariants = cva('flex min-w-progress-bar flex-col gap-2 text-body text-muted', {
  variants: {
    align: { start: 'items-start', end: 'items-end' },
    fluid: { true: 'w-full min-w-0', false: '' },
  },
  defaultVariants: { align: 'start', fluid: false },
});

export type ProgressProps = Omit<ComponentProps<'div'>, 'children' | 'role'> & {
  /** Done so far. */
  value: number;
  /** Total. */
  max: number;
  /** The unit after the numbers: "erledigt", "Zeilen geprüft". */
  label?: string;
  /** One sentence under the bar: what remains or what comes next. Gets a tick when done. */
  description?: ReactNode;
  /** `end` in the page header of a workbench. */
  align?: 'start' | 'end';
  /** The bar takes the full width (in a card, a dialog) instead of 240. */
  fluid?: boolean;
};

/** Progress with a number ("6 von 14 erledigt"). The bar only accompanies the number. */
export function Progress({
  value,
  max,
  label,
  description,
  align = 'start',
  fluid = false,
  className,
  ...rest
}: ProgressProps) {
  const countId = useId();
  const done = max > 0 && value >= max;
  return (
    <div
      {...rest}
      role={done ? 'status' : undefined}
      className={cn(progressVariants({ align, fluid }), className)}
    >
      <span id={countId} className="text-muted">
        <strong className="text-section leading-5 font-semibold text-default">{value}</strong>{' '}
        {progressText('of')} {max}
        {label ? ` ${label}` : ''}
      </span>
      <RadixProgress.Root
        value={value}
        max={max}
        aria-labelledby={countId}
        className={cn('relative h-progress w-progress-bar bg-progress-track', fluid && 'w-full')}
      >
        <RadixProgress.Indicator
          style={{ '--bar': percentOf(value, max) }}
          className="h-full w-(--bar) bg-progress-fill transition-all duration-move ease-move"
        />
      </RadixProgress.Root>
      {description ? (
        <span className="inline-flex items-center gap-1.5 text-meta text-muted">
          {done ? <Icon icon={CircleCheck} size="sm" className="text-status-positive" /> : null}
          {description}
        </span>
      ) : null}
    </div>
  );
}

// ── ProgressMeter: a value against a limit ────────────────────────────────────────────────

const STATE_ICON: Record<MeterState, IconComponent> = {
  under: CircleCheck,
  near: TriangleAlert,
  over: CircleAlert,
};

const stateText = cva('inline-flex items-center gap-1.5 text-meta-strong', {
  variants: {
    state: {
      under: 'text-status-positive',
      near: 'text-status-warning',
      over: 'text-status-critical',
    },
  },
});

const stateFill = cva('', {
  variants: {
    state: { under: 'bg-accent', near: 'bg-status-warning', over: 'bg-status-critical' },
  },
});

export type ProgressMeterProps = Omit<ComponentProps<'div'>, 'children' | 'role'> & {
  /** Title, also the accessible name: "Kleinunternehmergrenze 2027". */
  label: string;
  /** Measured value in cents. */
  value: number;
  /** The limit in cents. */
  limit: number;
  /**
   * Where the value stands against the limit. The caller decides it with the business rule
   * (R-KU-04 in the domain package); this block draws what it is given and computes no rule.
   */
  state: MeterState;
  /** Projection to the end of the period in cents, drawn as a dashed line. */
  projection?: number;
  currency?: string;
  /** Legend text of the value ("vereinnahmt"). */
  valueLabel?: string;
};

/**
 * A value against a fixed limit (Kleinunternehmergrenze, R-KU-04). The state is symbol + word,
 * and the limit (solid line) and the projection (dashed line) differ in form, not only in colour.
 */
export function ProgressMeter({
  label,
  value,
  limit,
  state,
  projection,
  currency = 'EUR',
  valueLabel = progressText('value'),
  className,
  ...rest
}: ProgressMeterProps) {
  const stateWord = progressText(state);
  const projectionPercent =
    projection !== undefined && projection <= limit && limit > 0
      ? ` (${String(Math.round((projection * 100) / limit))} %)`
      : '';
  const valueText = [
    `${formatMoney(value, currency)} ${progressText('of')} ${formatMoney(limit, currency)}`,
    projection === undefined
      ? undefined
      : `${progressText('projected')} ${formatMoney(projection, currency)}`,
    stateWord,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <div
      {...rest}
      className={cn('flex w-full min-w-0 flex-col gap-2.5 text-body text-muted', className)}
    >
      <div className="flex w-full flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <span className="font-semibold text-default">{label}</span>
        <span className={stateText({ state })}>
          <Icon icon={STATE_ICON[state]} size="sm" />
          {stateWord}
        </span>
      </div>
      <span className="inline-flex items-baseline gap-1.5">
        <Amount value={value} currency={currency} size="strong" />
        <span>
          {progressText('of')} {formatMoney(limit, currency)}
        </span>
      </span>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={Math.max(limit, value)}
        aria-valuenow={value}
        aria-valuetext={valueText}
        className="relative my-1 h-meter w-full bg-progress-track"
      >
        <div
          style={{ '--bar': `${String(meterPosition(value, limit))}%` }}
          className={cn(
            'h-full w-(--bar) transition-all duration-move ease-move',
            stateFill({ state }),
          )}
        />
        {projection === undefined ? null : (
          <span
            aria-hidden="true"
            style={{ '--at': `${String(meterPosition(projection, limit))}%` }}
            className="absolute -top-1 -bottom-1 left-(--at) w-0 -translate-x-1/2 border-l-tab border-dashed border-text-muted"
          />
        )}
        <span
          aria-hidden="true"
          style={{ '--at': `${String(meterPosition(limit, limit))}%` }}
          className="absolute -top-1 -bottom-1 left-(--at) w-0 -translate-x-1/2 border-l-tab border-line-total"
        />
      </div>
      <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0 text-meta text-muted">
        <li className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cn('inline-block h-2 w-3', stateFill({ state }))} />
          <span>
            {valueLabel}{' '}
            <strong className="font-semibold text-default">{formatMoney(value, currency)}</strong>
          </span>
        </li>
        {projection === undefined ? null : (
          <li className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-4 w-0 border-l-tab border-dashed border-text-muted"
            />
            <span>
              {progressText('projection')}{' '}
              <strong className="font-semibold text-default">
                {formatMoney(projection, currency)}
              </strong>
              {projectionPercent}
            </span>
          </li>
        )}
        <li className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="inline-block h-4 w-0 border-l-tab border-line-total"
          />
          <span>
            {progressText('limit')}{' '}
            <strong className="font-semibold text-default">{formatMoney(limit, currency)}</strong>
          </span>
        </li>
      </ul>
    </div>
  );
}
