import { Check, ChevronDown, LoaderCircle, Plus } from 'lucide-react';
import { Popover } from 'radix-ui';
import { useId, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { fieldAddon, fieldControl, fieldFrame, fieldIcon } from '../../lib/field.ts';
import {
  listGroupTitle,
  listItem,
  listItemLabel,
  listItemMeta,
  listSurface,
} from '../../lib/listbox.ts';
import { mergeRefs } from '../../lib/refs.ts';
import { matches, splitMatch } from '../../lib/search.ts';
import { useFormFieldControl } from '../FormField/field-context.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';

export type ComboboxOption = {
  value: string;
  label: string;
  /** Searched, too: customer number, address. Shown right in the row. */
  meta?: string;
  /** Options with the same group are listed under its title. */
  group?: string;
};

export type ComboboxProps = Omit<
  ComponentProps<'input'>,
  'value' | 'defaultValue' | 'onChange' | 'size' | 'type' | 'role' | 'children'
> & {
  options: readonly ComboboxOption[];
  value?: string | null;
  defaultValue?: string | null;
  onValueChange?: (value: string) => void;
  /** Called with the text; the caller loads the matching options. Without it the browser filters. */
  onSearch?: (text: string) => void;
  /** The search is running: spinner in the field and a status row. */
  loading?: boolean;
  /** Offers "Neu anlegen: „…“" at the end; called with the typed text. */
  onCreate?: (text: string) => void;
  /** Sentence when nothing matches; gets the text. Default: "Kein Treffer für „…“." */
  emptyText?: (query: string) => string;
  icon?: IconComponent;
  size?: 'md' | 'sm';
  invalid?: boolean;
  warning?: boolean;
  /** Frame class (width, placement); native attributes go to the input. */
  className?: string;
};

/**
 * A value out of a long or growing list, found by typing. WAI-ARIA "combobox with listbox": focus
 * stays in the field, ↓/↑ move, ↵ chooses, Esc closes and resets the text, Tab leaves unchanged.
 */
export function Combobox({
  options,
  value,
  defaultValue = null,
  onValueChange,
  onSearch,
  loading = false,
  onCreate,
  emptyText,
  icon,
  size,
  invalid,
  warning,
  className,
  placeholder,
  ref,
  ...rest
}: ComboboxProps) {
  const field = useFormFieldControl({ ...rest, invalid, warning, size });
  const generated = useId();
  const listId = `${generated}-list`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [inner, setInner] = useState<string | null>(defaultValue);
  const selected = value === undefined ? inner : value;
  const selectedLabel = options.find((o) => o.value === selected)?.label ?? '';
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState<string | null>(null); // null: not typing, show the chosen label
  const [active, setActive] = useState(0);
  const text = query ?? selectedLabel;
  const searching = query !== null && query !== '';

  const visible = useMemo(
    () => options.filter((o) => onSearch || !searching || matches(query, o.label, o.meta)),
    [options, onSearch, searching, query],
  );
  // Items of the list in display order: ungrouped first, then groups in order of appearance.
  const rows = useMemo(() => {
    const groups: string[] = [];
    for (const o of visible) if (o.group && !groups.includes(o.group)) groups.push(o.group);
    const ordered = [
      ...visible.filter((o) => !o.group),
      ...groups.flatMap((g) => visible.filter((o) => o.group === g)),
    ];
    return ordered;
  }, [visible]);
  const showCreate = onCreate !== undefined && searching;
  const itemCount = rows.length + (showCreate ? 1 : 0);
  const activeIndex = Math.min(active, Math.max(itemCount - 1, 0));
  const optionId = (index: number) => `${generated}-opt-${String(index)}`;

  function close() {
    setOpen(false);
    setQuery(null);
  }

  function choose(index: number) {
    if (showCreate && index === rows.length) {
      onCreate(query ?? '');
      close();
      return;
    }
    const option = rows[index];
    if (!option || field.disabled) return;
    setInner(option.value);
    onValueChange?.(option.value);
    close();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    rest.onKeyDown?.(event);
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!open) setOpen(true);
        else setActive((activeIndex + 1) % Math.max(itemCount, 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (!open) setOpen(true);
        else setActive((activeIndex - 1 + itemCount) % Math.max(itemCount, 1));
        break;
      case 'Enter':
        if (open && itemCount > 0) {
          event.preventDefault();
          choose(activeIndex);
        }
        break;
      case 'Escape':
        if (open) {
          event.preventDefault();
          event.stopPropagation();
        }
        close();
        break;
      case 'Tab':
        close();
        break;
      default:
    }
  }

  const state = field.disabled
    ? 'disabled'
    : field.invalid
      ? 'error'
      : field.warning
        ? 'warning'
        : 'default';
  const empty = emptyText ?? ((q: string) => uiText('comboboxEmpty', { query: q }));
  let lastGroup: string | undefined;

  return (
    <Popover.Root
      open={open && !field.disabled}
      onOpenChange={(next) => {
        if (next) setOpen(true);
        else close();
      }}
    >
      <Popover.Anchor asChild>
        <div
          className={cn(
            fieldFrame({ size: field.size, state }),
            'data-[state=open]:border-accent',
            className,
          )}
          data-state={open ? 'open' : 'closed'}
        >
          {icon ? <Icon icon={icon} className={fieldIcon} /> : null}
          <input
            {...rest}
            ref={mergeRefs(inputRef, ref)}
            id={field.id}
            type="text"
            role="combobox"
            autoComplete="off"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && itemCount > 0 ? optionId(activeIndex) : undefined}
            aria-describedby={field.describedBy}
            aria-invalid={field.invalid ? true : undefined}
            aria-busy={loading || undefined}
            required={field.required}
            disabled={field.disabled}
            placeholder={placeholder}
            value={text}
            className={fieldControl}
            onKeyDown={onKeyDown}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
              setOpen(true);
              onSearch?.(event.target.value);
            }}
            onClick={() => {
              if (!field.disabled) setOpen(true);
            }}
            onBlur={(event) => {
              rest.onBlur?.(event);
              // Leaving the field (not into the list) resets the text to the chosen value.
              if (!event.relatedTarget?.closest('[data-combobox-list]')) close();
            }}
          />
          <span className={cn(fieldAddon, 'text-muted')}>
            {loading ? (
              <Icon icon={LoaderCircle} className="animate-spinner" />
            ) : (
              <Icon
                icon={ChevronDown}
                className={cn('transition-transform duration-fade ease-fade', open && 'rotate-180')}
              />
            )}
          </span>
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          sideOffset={4}
          align="start"
          data-combobox-list=""
          onOpenAutoFocus={(event) => {
            event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (inputRef.current?.parentElement?.contains(event.target as Node))
              event.preventDefault();
          }}
          className={cn(listSurface, 'w-trigger')}
        >
          <ul
            id={listId}
            role="listbox"
            aria-label={rest['aria-label']}
            className="m-0 flex list-none flex-col p-0"
          >
            {rows.map((option, index) => {
              const showTitle = option.group !== undefined && option.group !== lastGroup;
              lastGroup = option.group;
              const hit = searching ? splitMatch(query, option.label) : null;
              const metaHit = searching && !hit && option.meta ? true : false;
              return (
                <ComboboxRow
                  key={option.value}
                  id={optionId(index)}
                  title={showTitle ? option.group : undefined}
                  active={index === activeIndex}
                  selected={option.value === selected}
                  onChoose={() => {
                    choose(index);
                  }}
                  onHover={() => {
                    setActive(index);
                  }}
                  meta={option.meta}
                  emphasisMeta={metaHit}
                >
                  {hit ? (
                    <>
                      {hit.before}
                      <strong className="font-semibold">{hit.hit}</strong>
                      {hit.after}
                    </>
                  ) : (
                    option.label
                  )}
                </ComboboxRow>
              );
            })}
            {showCreate ? (
              // eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keys act on the input (aria-activedescendant)
              <li
                id={optionId(rows.length)}
                role="option"
                aria-selected={false}
                data-highlighted={activeIndex === rows.length ? '' : undefined}
                className={cn(
                  listItem,
                  rows.length > 0 && 'mt-1 border-t-hairline border-line rounded-t-none',
                )}
                onMouseDown={(event) => {
                  event.preventDefault();
                }}
                onClick={() => {
                  choose(rows.length);
                }}
                onMouseMove={() => {
                  setActive(rows.length);
                }}
              >
                <Icon icon={Plus} className="text-muted" />
                <span className={listItemLabel}>{uiText('comboboxCreate', { text: query })}</span>
              </li>
            ) : null}
          </ul>
          {loading ? (
            <p role="status" aria-live="polite" className="text-meta px-3 py-2 text-muted">
              {uiText('comboboxLoading')}
            </p>
          ) : null}
          {!loading && rows.length === 0 && searching ? (
            <p role="status" aria-live="polite" className="px-3 py-2 text-muted">
              {empty(query)}
            </p>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ComboboxRow({
  id,
  title,
  active,
  selected,
  onChoose,
  onHover,
  meta,
  emphasisMeta,
  children,
}: {
  id: string;
  title: string | undefined;
  active: boolean;
  selected: boolean;
  onChoose: () => void;
  onHover: () => void;
  meta: string | undefined;
  emphasisMeta: boolean;
  children: ReactNode;
}) {
  return (
    <>
      {title ? (
        <li role="presentation" className={listGroupTitle}>
          {title}
        </li>
      ) : null}
      {/* eslint-disable-next-line jsx-a11y/click-events-have-key-events -- keys act on the input (aria-activedescendant) */}
      <li
        id={id}
        role="option"
        aria-selected={selected}
        data-highlighted={active ? '' : undefined}
        className={listItem}
        onMouseDown={(event) => {
          event.preventDefault();
        }}
        onClick={onChoose}
        onMouseMove={onHover}
      >
        <span className={listItemLabel}>{children}</span>
        {meta ? (
          <span className={cn(listItemMeta, emphasisMeta && 'font-semibold')}>{meta}</span>
        ) : null}
        {selected ? <Icon icon={Check} className="flex-none text-accent-text" /> : null}
      </li>
    </>
  );
}
