import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { Dialog } from 'radix-ui';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { matches, splitMatch } from '../../lib/search.ts';
import { Icon, type IconComponent } from '../../primitives/Icon/index.ts';
import { KbdGroup } from '../../primitives/Kbd/index.ts';

// The command palette: one field, a list of actions and places, all by keyboard. cmdk does the
// list (arrows, Enter, filtering), Radix Dialog does the layer (focus trap, Esc, scrim).
// Spec: components/CommandItem.

const QueryContext = createContext('');

export type CommandPaletteProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Name of the dialog ("Befehle und Navigation"). */
  label: string;
  placeholder: string;
  emptyLabel: string;
  /** The key hints at the bottom. */
  footer?: ReactNode;
  /** `CommandGroup`s with `CommandItem`s. */
  children: ReactNode;
};

export function CommandPalette({
  open,
  onOpenChange,
  query,
  onQueryChange,
  label,
  placeholder,
  emptyLabel,
  footer,
  children,
}: CommandPaletteProps) {
  const returnTo = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-scrim bg-scrim" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            returnTo.current =
              document.activeElement instanceof HTMLElement ? document.activeElement : null;
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnTo.current?.focus();
          }}
          className="fixed start-1/2 top-16 z-dialog w-palette max-w-full -translate-x-1/2 overflow-hidden rounded-panel border-hairline border-line bg-surface-raised text-body text-default shadow-popover"
        >
          <Dialog.Title className="sr-only">{label}</Dialog.Title>
          <QueryContext value={query}>
            <Command
              label={label}
              loop
              filter={(value, search, keywords) =>
                matches(search, value, ...(keywords ?? [])) ? 1 : 0
              }
            >
              <div className="flex h-12 items-center gap-2.5 border-b-hairline border-line px-4">
                <Icon icon={Search} className="flex-none text-hint" />
                <Command.Input
                  value={query}
                  onValueChange={onQueryChange}
                  placeholder={placeholder}
                  aria-label={label}
                  className="text-body h-full min-w-0 flex-1 border-0 bg-transparent text-default outline-none placeholder:text-hint"
                />
              </div>
              <Command.List className="max-h-palette-max overflow-y-auto p-2">
                <Command.Empty className="text-body px-3 py-6 text-center text-muted">
                  {emptyLabel}
                </Command.Empty>
                {children}
              </Command.List>
              {footer ? (
                <div className="text-meta flex items-center gap-4 border-t-hairline border-line px-4 py-2 text-hint">
                  {footer}
                </div>
              ) : null}
            </Command>
          </QueryContext>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function CommandGroup({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Command.Group
      heading={heading}
      className="[&_[cmdk-group-heading]]:text-caps [&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-hint"
    >
      {children}
    </Command.Group>
  );
}

export type CommandItemProps = {
  /** What is shown and searched. */
  title: string;
  icon: IconComponent;
  /** Display only: `"N"` or `["G", "R"]`. */
  shortcut?: string | readonly string[];
  /** A quiet second text after the title (number, recipient, amount) – found hits show it. */
  detail?: string;
  keywords?: readonly string[];
  /** Unique across the palette. */
  id: string;
  onSelect: () => void;
  className?: string;
};

/** One row: icon, title (the match in bold), shortcut. */
export function CommandItem({
  title,
  icon,
  shortcut,
  detail,
  keywords,
  id,
  onSelect,
  className,
}: CommandItemProps) {
  const query = useContext(QueryContext);
  const parts = splitMatch(query, title);
  const keys = shortcut === undefined ? [] : typeof shortcut === 'string' ? [shortcut] : shortcut;
  return (
    <Command.Item
      value={`${id} ${title}`}
      keywords={[title, ...(detail ? [detail] : []), ...(keywords ?? [])]}
      onSelect={onSelect}
      className={cn(
        'flex h-10 cursor-pointer items-center gap-3 rounded-control px-3 text-default',
        'data-[selected=true]:bg-surface-selected',
        className,
      )}
    >
      <Icon icon={icon} className="flex-none text-muted" />
      <span className="min-w-0 flex-1 truncate">
        {parts ? (
          <>
            {parts.before}
            <strong className="font-semibold">{parts.hit}</strong>
            {parts.after}
          </>
        ) : (
          title
        )}
      </span>
      {detail ? (
        <span className="text-meta max-w-1/2 min-w-0 truncate text-muted">{detail}</span>
      ) : null}
      {keys.length > 0 ? <KbdGroup keys={keys} mode="sequence" /> : null}
    </Command.Item>
  );
}

/** ⌘K / Ctrl+K toggles the palette, also while a field has the focus. */
export function useCommandPaletteShortcut(toggle: () => void): void {
  const latest = useRef(toggle);
  useEffect(() => {
    latest.current = toggle;
  });
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.isComposing || event.key.toLowerCase() !== 'k') return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      event.preventDefault();
      latest.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, []);
}
