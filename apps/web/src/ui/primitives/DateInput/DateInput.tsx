import { Calendar } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useRef, useState, type ComponentProps, type KeyboardEvent } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldControl, fieldFrame } from '../../lib/field.ts';
import { mergeRefs } from '../../lib/refs.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';
import { Icon } from '../Icon/index.ts';
import { calendarSurface, DateCalendar } from './DateCalendar.tsx';
import { dateText } from './DateInput.messages.ts';
import { isoToGerman, parseGermanDate, todayIso } from './iso.ts';
import {
  defaultDatePresets,
  defaultRangePresets,
  type DatePreset,
  type DateRangePreset,
  type DateRangeValue,
} from './presets.ts';

// A date field to type ("TT.MM.JJJJ") with a calendar next to it – one date or a range with quick
// picks. The value is an ISO business day `YYYY-MM-DD` (never a `Date`), the text is German.
// Typing is the fast way, the calendar the help; both are equal. Typing "14.6." adds the current
// year, "14.6.27" means 2027; on leaving the field the text becomes "14.06.2027".

type Common = {
  /** ISO dates; days outside are disabled and cannot be typed. */
  min?: string;
  max?: string;
  size?: 'md' | 'sm';
  invalid?: boolean;
  /** Final: no calendar button, no typing. */
  readOnly?: boolean;
  disabled?: boolean;
  /** Today as ISO date – default: the clock. For tests and for server time. */
  today?: string;
  /** Called when the text left in a field is no date, does not exist (31.06.), is outside min/max or the end lies before the start (and again when it is fine). */
  onUnreadableChange?: (unreadable: boolean) => void;
  /** Frame class (width, placement). */
  className?: string;
  /** Open at the start (gallery, tests). */
  defaultOpen?: boolean;
};

type InputAttrs = Omit<
  ComponentProps<'input'>,
  | 'value'
  | 'defaultValue'
  | 'onChange'
  | 'size'
  | 'type'
  | 'readOnly'
  | 'disabled'
  | 'min'
  | 'max'
  | 'className'
>;

export type DateInputProps = Common &
  InputAttrs &
  (
    | {
        mode?: 'single';
        value?: string | null;
        onValueChange?: (value: string | null) => void;
        /** `[]` hides the quick picks. Default: "Heute", "Monatsende". */
        presets?: readonly DatePreset[];
      }
    | {
        mode: 'range';
        value?: DateRangeValue;
        onValueChange?: (value: DateRangeValue) => void;
        /** Default: "Dieser Monat", "Letzter Monat", "Dieses Quartal". */
        presets?: readonly DateRangePreset[];
      }
  );

const EMPTY: DateRangeValue = { from: null, to: null };

export function DateInput(props: DateInputProps) {
  const {
    min,
    max,
    size,
    invalid,
    readOnly = false,
    disabled,
    today: todayProp,
    onUnreadableChange,
    className,
    defaultOpen = false,
    ...restWithMode
  } = props;
  const today = todayProp ?? todayIso();
  const field = useFormFieldControl({ ...restWithMode, invalid, size, disabled });
  const [open, setOpen] = useState(defaultOpen);
  const [drafts, setDrafts] = useState<{ from: string | null; to: string | null }>(EMPTY);
  const [bad, setBad] = useState<{ from: boolean; to: boolean }>({ from: false, to: false });
  const [anchor, setAnchor] = useState<string | null>(null);
  const firstRef = useRef<HTMLInputElement>(null);
  const secondRef = useRef<HTMLInputElement>(null);
  const range = props.mode === 'range';
  // Uncontrolled when `value` is not given: the block keeps the value itself.
  const [innerValue, setInnerValue] = useState<DateRangeValue>(EMPTY);
  const controlled = props.value !== undefined;
  const value: DateRangeValue = controlled
    ? range
      ? (props.value as DateRangeValue)
      : { from: props.value as string | null, to: null }
    : innerValue;

  // Native attributes for the (first) input.
  const {
    mode: _mode,
    value: _value,
    onValueChange: _onValueChange,
    presets: _presets,
    id: _id,
    ref,
    ...attrs
  } = restWithMode;

  function emit(next: DateRangeValue) {
    if (!controlled) setInnerValue(next);
    if (props.mode === 'range') props.onValueChange?.(next);
    else props.onValueChange?.(next.from);
  }

  function setUnreadable(key: 'from' | 'to', flag: boolean) {
    const next = { ...bad, [key]: flag };
    if (next.from !== bad.from || next.to !== bad.to) {
      setBad(next);
      if ((next.from || next.to) !== (bad.from || bad.to))
        onUnreadableChange?.(next.from || next.to);
    }
  }

  /** Takes a parsed date for one end of the value; `false` when it is unreadable, outside or crossed. */
  function accept(key: 'from' | 'to', parsed: string | null | undefined): boolean {
    const outside = typeof parsed === 'string' && ((min && parsed < min) || (max && parsed > max));
    const other = key === 'from' ? value.to : value.from;
    const crossed =
      typeof parsed === 'string' &&
      other !== null &&
      (key === 'from' ? parsed > other : parsed < other);
    if (parsed === undefined || outside || crossed) {
      setUnreadable(key, true);
      return false;
    }
    setUnreadable(key, false);
    setDrafts({ ...drafts, [key]: null });
    if (parsed !== value[key]) emit({ ...value, [key]: parsed });
    return true;
  }

  function commit(key: 'from' | 'to') {
    const draft = drafts[key];
    if (draft === null) return;
    accept(key, parseGermanDate(draft, today));
  }

  /** `T` in the field: today. If today is not allowed here, it stays in the field as unreadable. */
  function setToday(key: 'from' | 'to') {
    if (!accept(key, today)) setDrafts({ ...drafts, [key]: isoToGerman(today) });
  }

  function onKeyDown(key: 'from' | 'to', event: KeyboardEvent<HTMLInputElement>) {
    attrs.onKeyDown?.(event);
    if (event.key === 'Enter') commit(key);
    else if (
      (event.key === 't' || event.key === 'T') &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      !readOnly
    ) {
      event.preventDefault();
      setToday(key);
    } else if (event.key === 'ArrowDown' && event.altKey && !readOnly) {
      event.preventDefault();
      setOpen(true);
    } else if (event.key === 'Escape' && !open && drafts[key] !== null) {
      event.preventDefault();
      setDrafts({ ...drafts, [key]: null });
      setUnreadable(key, false);
    }
  }

  function pick(next: DateRangeValue) {
    setDrafts(EMPTY);
    setBad({ from: false, to: false });
    if (bad.from || bad.to) onUnreadableChange?.(false);
    emit(next);
  }

  function onDayClick(iso: string) {
    if (!range) {
      pick({ from: iso, to: null });
      close();
    } else if (anchor === null) {
      setAnchor(iso);
      pick({ from: iso, to: null });
    } else {
      pick(iso < anchor ? { from: iso, to: anchor } : { from: anchor, to: iso });
      setAnchor(null);
      close();
    }
  }

  function close() {
    setOpen(false);
    setAnchor(null);
  }

  const presets = range
    ? (props.presets ?? defaultRangePresets(today))
    : (props.presets ?? defaultDatePresets(today));
  const state = field.disabled
    ? 'disabled'
    : field.invalid
      ? 'error'
      : readOnly
        ? 'readonly'
        : field.warning
          ? 'warning'
          : 'default';

  function renderInput(key: 'from' | 'to') {
    const text = drafts[key] ?? (value[key] ? isoToGerman(value[key]) : '');
    const wrong = bad[key];
    return (
      <input
        {...(key === 'from' ? attrs : {})}
        ref={key === 'from' ? mergeRefs(ref, firstRef) : secondRef}
        id={key === 'from' ? field.id : undefined}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        readOnly={readOnly}
        disabled={field.disabled}
        required={field.required}
        placeholder={dateText('placeholder')}
        {...(range ? { 'aria-label': dateText(key === 'from' ? 'from' : 'to') } : {})}
        aria-describedby={field.describedBy}
        aria-invalid={field.invalid || wrong ? true : undefined}
        className={cn(fieldControl, 'tabular-nums')}
        onChange={(event) => {
          setDrafts({ ...drafts, [key]: event.target.value });
          if (wrong && parseGermanDate(event.target.value, today) !== undefined)
            setUnreadable(key, false);
        }}
        onBlur={(event) => {
          if (key === 'from') attrs.onBlur?.(event);
          commit(key);
        }}
        onKeyDown={(event) => {
          onKeyDown(key, event);
        }}
      />
    );
  }

  const frame = (key: 'from' | 'to', withButton: boolean) => (
    <div
      data-state={open ? 'open' : 'closed'}
      className={cn(
        fieldFrame({ size: field.size, state: bad[key] ? 'error' : state }),
        'data-[state=open]:border-accent',
        !range && className,
      )}
    >
      {renderInput(key)}
      {withButton && !readOnly ? (
        <Popover.Trigger asChild>
          <button
            type="button"
            disabled={field.disabled}
            aria-label={dateText('openCalendar')}
            aria-haspopup="dialog"
            className="-me-1 inline-flex flex-none cursor-pointer items-center justify-center rounded-control border-0 bg-transparent p-1 text-muted transition-colors duration-hover ease-move hover:bg-surface-hover hover:text-default aria-expanded:bg-surface-hover aria-expanded:text-default disabled:cursor-not-allowed disabled:text-disabled disabled:hover:bg-transparent data-[force~=hover]:bg-surface-hover"
          >
            <Icon icon={Calendar} />
          </button>
        </Popover.Trigger>
      ) : null}
    </div>
  );

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setAnchor(null);
      }}
    >
      <Popover.Anchor asChild>
        {range ? (
          <div
            role="group"
            aria-label={undefined}
            className={cn('flex w-full items-center gap-2', className)}
          >
            {frame('from', false)}
            <span aria-hidden="true" className="text-hint">
              {dateText('separator')}
            </span>
            {frame('to', true)}
          </div>
        ) : (
          frame('from', true)
        )}
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={16}
          role="dialog"
          aria-label={dateText('calendar')}
          onOpenAutoFocus={(event) => {
            event.preventDefault(); // the grid takes the focus (react-day-picker autoFocus)
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            firstRef.current?.focus();
          }}
          className={cn(
            calendarSurface,
            'data-[state=closed]:animate-fade-out data-[state=open]:animate-rise-in',
          )}
        >
          {range ? (
            <DateCalendar
              mode="range"
              focusOnMount
              today={today}
              min={min}
              max={max}
              value={value}
              presets={presets as readonly DateRangePreset[]}
              onPreset={(preset) => {
                pick(preset);
                close();
              }}
              onDayClick={onDayClick}
            />
          ) : (
            <DateCalendar
              mode="single"
              focusOnMount
              today={today}
              min={min}
              max={max}
              value={value.from}
              presets={presets as readonly DatePreset[]}
              onPreset={(preset) => {
                pick({ from: preset, to: null });
                close();
              }}
              onDayClick={onDayClick}
            />
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
