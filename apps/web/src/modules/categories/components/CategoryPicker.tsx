// The picker for a booking category (SCR-32): a field that opens a searchable list with the
// sections "Favoriten" and the groups, each entry with name, explanation and the line of the EÜR
// form. Composed of library blocks (Popover, Input, Button); the library's Combobox cannot show an
// explanation and a star per row. Keyboard: Enter/Space/↓ on the field open it, typing searches,
// ↑/↓ move, ↵ chooses, ⇧↵ marks a favourite, Esc closes.
import { CATEGORY_GROUPS, type Category, type CategoryDirection } from '@billjack/contracts';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, Search, Star } from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { useApiClient } from '../../../api/index.ts';
import {
  Button,
  cn,
  Icon,
  ToggleButton,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useFormFieldControl,
} from '../../../ui/index.ts';
import { categoryListOptions, useSetFavorite } from '../api.ts';
import { categoryText, GROUP_MESSAGE } from '../categories.messages.ts';
import { euerLineText, matchesQuery } from '../category-text.ts';

export type CategoryPickerProps = {
  /** The chosen category (ID), or `null`. */
  value: string | null;
  onValueChange: (id: string, category: Category) => void;
  /** Only categories of this direction (an expense receipt: `expense`). */
  direction?: CategoryDirection;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  'aria-label'?: string;
  'aria-labelledby'?: string;
  'aria-describedby'?: string;
};

type Section = { readonly key: string; readonly title: string; readonly items: Category[] };

function sectionsOf(categories: readonly Category[]): Section[] {
  const favorites = categories.filter((category) => category.isFavorite);
  const sections: Section[] = [];
  if (favorites.length > 0) {
    sections.push({ key: 'favorites', title: categoryText('pickerFavorites'), items: favorites });
  }
  for (const group of CATEGORY_GROUPS) {
    const items = categories.filter((category) => !category.isFavorite && category.group === group);
    if (items.length > 0) {
      sections.push({ key: group, title: categoryText(GROUP_MESSAGE[group]), items });
    }
  }
  return sections;
}

export function CategoryPicker({
  value,
  onValueChange,
  direction,
  placeholder = categoryText('pickerPlaceholder'),
  className,
  ...rest
}: CategoryPickerProps) {
  const field = useFormFieldControl({ ...rest });
  const client = useApiClient();
  const query = useQuery(categoryListOptions(client, { archived: 'exclude', direction }));
  const favorite = useSetFavorite();
  const uid = useId();
  const listId = `${uid}-list`;
  const optionId = (index: number) => `${uid}-option-${String(index)}`;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const all = useMemo(() => query.data?.items ?? [], [query.data]);
  const selected = all.find((category) => category.id === value) ?? null;
  const sections = useMemo(
    () => sectionsOf(all.filter((c) => matchesQuery(text, c.name, c.description))),
    [all, text],
  );
  const flat = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const activeIndex = Math.min(active, Math.max(flat.length - 1, 0));
  const activeId = flat.length > 0 ? optionId(activeIndex) : undefined;

  // Keep the highlighted row in view while moving with the keyboard.
  useEffect(() => {
    if (!open || activeId === undefined) return;
    const row = listRef.current?.querySelector(`[id="${activeId}"]`);
    if (row instanceof HTMLElement && typeof row.scrollIntoView === 'function') {
      row.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeId]);

  // An `aria-label` replaces the content as the name: say the chosen value in it, too.
  const fieldLabel = rest['aria-label']
    ? selected
      ? `${rest['aria-label']}: ${selected.name}`
      : rest['aria-label']
    : undefined;

  const choose = (category: Category) => {
    onValueChange(category.id, category);
    setOpen(false);
  };

  const toggleFavorite = (category: Category) => {
    favorite.mutate({ id: category.id, favorite: !category.isFavorite });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const count = flat.length;
    const current = flat[activeIndex];
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (count > 0) setActive((activeIndex + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        if (count > 0) setActive((activeIndex - 1 + count) % count);
        break;
      case 'Home':
        if (count > 0 && text === '') {
          event.preventDefault();
          setActive(0);
        }
        break;
      case 'End':
        if (count > 0 && text === '') {
          event.preventDefault();
          setActive(count - 1);
        }
        break;
      case 'Enter':
        event.preventDefault();
        if (!current) break;
        if (event.shiftKey) toggleFavorite(current);
        else choose(current);
        break;
      default:
    }
  };

  return (
    <Popover
      open={open && !field.disabled}
      onOpenChange={(next) => {
        setOpen(next);
        setText('');
        setActive(0);
      }}
    >
      <PopoverTrigger asChild>
        <Button
          id={field.id}
          variant="secondary"
          disabled={field.disabled}
          aria-describedby={field.describedBy}
          aria-invalid={field.invalid ? true : undefined}
          aria-label={fieldLabel}
          aria-labelledby={rest['aria-labelledby']}
          className={cn('w-full justify-between', className)}
        >
          <span className="flex min-w-0 flex-1 items-baseline gap-2 text-start">
            <span className={cn('truncate', selected === null && 'text-muted')}>
              {selected?.name ?? placeholder}
            </span>
            {selected?.placement ? (
              <span className="text-meta flex-none text-hint">
                {euerLineText(selected.placement)}
              </span>
            ) : null}
          </span>
          <Icon icon={ChevronDown} className="flex-none text-muted" />
        </Button>
      </PopoverTrigger>
      <PopoverContent role="dialog" aria-label={categoryText('pickerPopupLabel')}>
        <div className="flex flex-col gap-2">
          <Input
            type="text"
            role="combobox"
            icon={Search}
            autoComplete="off"
            spellCheck={false}
            aria-label={categoryText('pickerSearchLabel')}
            aria-expanded
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={activeId}
            placeholder={categoryText('pickerSearchPlaceholder')}
            value={text}
            onKeyDown={onKeyDown}
            onChange={(event) => {
              setText(event.target.value);
              setActive(0);
            }}
          />
          {query.isPending ? (
            <p role="status" className="m-0 text-muted">
              {categoryText('pickerLoading')}
            </p>
          ) : query.isError ? (
            <div role="alert" className="flex items-center justify-between gap-2">
              <span className="text-status-critical">{categoryText('loadFailed')}</span>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  void query.refetch();
                }}
              >
                {categoryText('retry')}
              </Button>
            </div>
          ) : flat.length === 0 ? (
            <p role="status" className="m-0 text-muted">
              {text === ''
                ? categoryText('pickerEmpty')
                : categoryText('pickerNoHits', { query: text })}
            </p>
          ) : null}
          <ul
            ref={listRef}
            id={listId}
            role="listbox"
            aria-label={categoryText('pickerListLabel')}
            className="m-0 flex max-h-list list-none flex-col overflow-y-auto p-0"
          >
            {sections.map((section) => (
              <SectionRows key={section.key} title={section.title}>
                {section.items.map((category) => {
                  const position = flat.indexOf(category);
                  return (
                    <Row
                      key={category.id}
                      id={optionId(position)}
                      category={category}
                      selected={category.id === value}
                      highlighted={position === activeIndex}
                      onHover={() => {
                        setActive(position);
                      }}
                      onChoose={() => {
                        choose(category);
                      }}
                      onToggleFavorite={() => {
                        toggleFavorite(category);
                      }}
                    />
                  );
                })}
              </SectionRows>
            ))}
          </ul>
          <p className="text-meta m-0 text-hint">{categoryText('pickerKeys')}</p>
        </div>
      </PopoverContent>
    </Popover>
  );
}

function SectionRows({ title, children }: { title: string; children: ReactNode }) {
  return (
    <>
      <li role="presentation" className="text-caps px-3 py-1.5 text-hint">
        {title}
      </li>
      {children}
    </>
  );
}

function Row({
  id,
  category,
  selected,
  highlighted,
  onHover,
  onChoose,
  onToggleFavorite,
}: {
  id: string;
  category: Category;
  selected: boolean;
  highlighted: boolean;
  onHover: () => void;
  onChoose: () => void;
  onToggleFavorite: () => void;
}) {
  // The focus stays in the search field: pressing a row must not take it away.
  const keepFocus = (event: MouseEvent) => {
    event.preventDefault();
  };
  return (
    <li
      id={id}
      role="option"
      aria-selected={selected}
      data-highlighted={highlighted ? '' : undefined}
      className="flex items-start gap-1 rounded-control data-[highlighted]:bg-surface-selected"
    >
      <Button
        variant="quiet"
        tabIndex={-1}
        onMouseDown={keepFocus}
        onMouseEnter={onHover}
        onClick={onChoose}
        className="h-auto min-w-0 flex-1 flex-col items-stretch justify-start gap-0.5 whitespace-normal px-3 py-1.5 text-start font-normal text-default"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className={cn('min-w-0 truncate', highlighted && 'font-semibold')}>
            {category.name}
          </span>
          {category.placement ? (
            <span className="text-meta flex-none text-hint">
              {euerLineText(category.placement)}
            </span>
          ) : null}
        </span>
        {category.description ? (
          <span className="text-meta text-muted">{category.description}</span>
        ) : null}
      </Button>
      <ToggleButton
        size="sm"
        icon={Star}
        tabIndex={-1}
        pressed={category.isFavorite}
        onPressedChange={onToggleFavorite}
        label={categoryText(category.isFavorite ? 'favoriteRemove' : 'favoriteAdd', {
          name: category.name,
        })}
        className="mt-1 flex-none"
        onMouseDown={keepFocus}
      />
    </li>
  );
}
