import { ChevronLeft, ChevronRight } from 'lucide-react';
import { DayPicker, type Matcher } from 'react-day-picker';
import { de } from 'react-day-picker/locale';
import { cn } from '../../lib/cn.ts';
import { Button } from '../Button/index.ts';
import { Icon } from '../Icon/index.ts';
import { dateText } from './DateInput.messages.ts';
import { dateToIso, isoToDate } from './iso.ts';
import type { DatePreset, DateRangePreset, DateRangeValue } from './presets.ts';

// The calendar surface of DateInput: month grid (react-day-picker, German, week from Monday)
// and the quick picks below. Measures: components/DateInput/styles.css – panel like Select,
// cell size-control-sm, 7 columns, padding space-1.

type Common = {
  /** Today as ISO date (the ring); the clock of the caller. */
  today: string;
  min?: string | undefined;
  max?: string | undefined;
  /** Month shown first (ISO date of any day in it). */
  month?: string | undefined;
  onDayClick: (iso: string) => void;
  /** Gallery only: shows hover / keyboard focus on a day without a pointer. */
  forcedDays?: { hover?: string; focus?: string };
  /** Move focus into the grid on mount (the popover does; the static gallery does not). */
  focusOnMount?: boolean;
  className?: string;
};

export type DateCalendarProps = Common &
  (
    | {
        mode: 'single';
        value: string | null;
        presets: readonly DatePreset[];
        onPreset: (value: string) => void;
      }
    | {
        mode: 'range';
        value: DateRangeValue;
        presets: readonly DateRangePreset[];
        onPreset: (value: { from: string; to: string }) => void;
      }
  );

const navButton =
  'absolute top-1 inline-flex size-control-sm items-center justify-center rounded-control border-hairline border-transparent text-muted transition-colors duration-hover ease-move hover:bg-surface-hover hover:text-default';

const classNames = {
  root: 'relative flex flex-col p-1 pb-1.5 text-body tabular-nums',
  months: 'flex flex-col',
  month: 'flex flex-col gap-1',
  month_caption: 'flex h-control-sm items-center justify-center',
  caption_label: 'text-body font-semibold',
  nav: 'contents',
  button_previous: `${navButton} left-1`,
  button_next: `${navButton} right-1`,
  chevron: 'size-icon fill-current',
  month_grid: 'border-separate border-spacing-0',
  weekday: 'size-control-sm p-0 text-center align-middle text-caps uppercase text-hint',
  day: 'group/day p-0 text-center',
  day_button:
    'm-0 inline-flex size-control-sm cursor-pointer items-center justify-center rounded-control border-hairline border-transparent bg-transparent p-0 text-body font-regular text-default transition-colors duration-hover ease-move hover:bg-surface-hover disabled:cursor-not-allowed ' +
    'group-[.is-today]/day:border-text-muted group-[.is-today]/day:font-semibold ' +
    'group-[.is-outside]/day:text-hint ' +
    'group-[.is-disabled]/day:cursor-not-allowed group-[.is-disabled]/day:bg-transparent group-[.is-disabled]/day:text-disabled ' +
    'group-[.is-selected:not(.is-range-middle)]/day:border-accent group-[.is-selected:not(.is-range-middle)]/day:bg-accent group-[.is-selected:not(.is-range-middle)]/day:font-semibold group-[.is-selected:not(.is-range-middle)]/day:text-on-accent ' +
    'group-[.is-force-hover]/day:bg-surface-hover group-[.is-force-focus]/day:focus-ring',
  today: 'is-today',
  outside: 'is-outside',
  disabled: 'is-disabled',
  selected: 'is-selected',
  range_start: 'is-range-start rounded-s-control bg-surface-selected',
  range_middle: 'is-range-middle bg-surface-selected',
  range_end: 'is-range-end rounded-e-control bg-surface-selected',
  hidden: 'invisible',
};

export function DateCalendar(props: DateCalendarProps) {
  const { today, min, max, month, onDayClick, forcedDays, focusOnMount, className } = props;
  const disabled: Matcher[] = [];
  if (min) disabled.push({ before: isoToDate(min) });
  if (max) disabled.push({ after: isoToDate(max) });
  const base = month ?? (props.mode === 'single' ? props.value : props.value.from) ?? today;
  const modifiers: Record<string, Date> = {};
  if (forcedDays?.hover) modifiers.forceHover = isoToDate(forcedDays.hover);
  if (forcedDays?.focus) modifiers.forceFocus = isoToDate(forcedDays.focus);
  const shared = {
    locale: de,
    weekStartsOn: 1 as const,
    showOutsideDays: true,
    fixedWeeks: false,
    today: isoToDate(today),
    defaultMonth: isoToDate(base),
    disabled,
    classNames,
    modifiers,
    modifiersClassNames: { forceHover: 'is-force-hover', forceFocus: 'is-force-focus' },
    labels: {
      labelPrevious: () => dateText('previousMonth'),
      labelNext: () => dateText('nextMonth'),
    },
    components: {
      Chevron: ({ orientation }: { orientation?: string }) => (
        <Icon icon={orientation === 'left' ? ChevronLeft : ChevronRight} />
      ),
    },
    onDayClick: (day: Date) => {
      onDayClick(dateToIso(day));
    },
    ...(focusOnMount ? { autoFocus: true } : {}),
  };
  const picker =
    props.mode === 'single' ? (
      <DayPicker
        {...shared}
        mode="single"
        selected={props.value ? isoToDate(props.value) : undefined}
      />
    ) : (
      <DayPicker
        {...shared}
        mode="range"
        selected={{
          from: props.value.from ? isoToDate(props.value.from) : undefined,
          to: props.value.to ? isoToDate(props.value.to) : undefined,
        }}
      />
    );
  const inRange = (iso: string) => (!min || iso >= min) && (!max || iso <= max);
  return (
    <div className={cn('flex w-min min-w-menu-min flex-col', className)}>
      {picker}
      {props.presets.length > 0 ? (
        <div
          role="group"
          aria-label={dateText('presets')}
          className="mt-1 flex flex-wrap gap-1 border-line border-t-hairline pt-1"
        >
          {props.mode === 'single'
            ? props.presets.map((preset) => (
                <Button
                  key={preset.label}
                  variant="quiet"
                  size="sm"
                  disabled={!inRange(preset.value)}
                  onClick={() => {
                    props.onPreset(preset.value);
                  }}
                >
                  {preset.label}
                </Button>
              ))
            : props.presets.map((preset) => (
                <Button
                  key={preset.label}
                  variant="quiet"
                  size="sm"
                  disabled={!inRange(preset.value.from) || !inRange(preset.value.to)}
                  onClick={() => {
                    props.onPreset(preset.value);
                  }}
                >
                  {preset.label}
                </Button>
              ))}
        </div>
      ) : null}
    </div>
  );
}

/** The floating surface around the calendar (the gallery draws it in the flow). */
export const calendarSurface =
  'z-popover inline-flex rounded-panel border-hairline border-line bg-surface-raised text-default shadow-overlay';
