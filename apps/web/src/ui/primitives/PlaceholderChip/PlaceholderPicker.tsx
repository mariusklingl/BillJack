import { Popover } from 'radix-ui';
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { fieldControl } from '../../lib/field.ts';
import { listSurface } from '../../lib/listbox.ts';
import { placeholderText } from './PlaceholderChip.messages.ts';
import {
  filterPlaceholders,
  PlaceholderList,
  placeholderOptionId,
  type PlaceholderGroup,
} from './PlaceholderList.tsx';

export type PlaceholderPickerProps = {
  groups: readonly PlaceholderGroup[];
  /** Called with the key of the chosen placeholder; the list closes. */
  onSelect: (token: string) => void;
  /** The element that opens the list: the text action "Platzhalter einfügen" (a Button). */
  children: ReactNode;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
};

/**
 * "Platzhalter einfügen": a popover with a search field over the list. ↓/↑ move, ↵ inserts,
 * Esc closes. (Typing `{{` in the text opens the same list at the cursor – that is the editor's job,
 * it uses PlaceholderList.)
 */
export function PlaceholderPicker({
  groups,
  onSelect,
  children,
  open,
  defaultOpen,
  onOpenChange,
}: PlaceholderPickerProps) {
  const prefix = useId();
  const [inner, setInner] = useState(defaultOpen ?? false);
  const isOpen = open ?? inner;
  const [query, setQuery] = useState('');
  const [active, setActive] = useState<string | undefined>(undefined);
  const flat = filterPlaceholders(groups, query).flatMap((group) => group.items);
  const current = flat.find((item) => item.token === active) ?? flat[0];

  function changeOpen(next: boolean) {
    if (!next) {
      setQuery('');
      setActive(undefined);
    }
    setInner(next);
    onOpenChange?.(next);
  }

  function choose(token: string) {
    onSelect(token);
    changeOpen(false);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const index = current ? flat.indexOf(current) : -1;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(flat[(index + step + flat.length) % flat.length]?.token);
    } else if (event.key === 'Enter' && current) {
      event.preventDefault();
      choose(current.token);
    }
  }

  return (
    <Popover.Root open={isOpen} onOpenChange={changeOpen}>
      <Popover.Trigger asChild>{children}</Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="bottom"
          align="start"
          sideOffset={4}
          collisionPadding={16}
          className={cn(
            listSurface,
            'w-popover gap-1 data-[state=closed]:animate-fade-out data-[state=open]:animate-rise-in',
          )}
        >
          <input
            type="text"
            role="combobox"
            aria-label={placeholderText('search')}
            aria-expanded
            aria-controls={`${prefix}-list`}
            aria-autocomplete="list"
            aria-activedescendant={current ? placeholderOptionId(prefix, current.token) : undefined}
            autoComplete="off"
            value={query}
            placeholder={placeholderText('search')}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(undefined);
            }}
            onKeyDown={onKeyDown}
            className={cn(
              fieldControl,
              'h-control-sm flex-none rounded-control border-b-hairline border-line px-3 text-body',
            )}
          />
          <PlaceholderList
            id={`${prefix}-list`}
            groups={groups}
            query={query}
            activeToken={current?.token}
            onActiveChange={setActive}
            onSelect={choose}
            idPrefix={prefix}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
