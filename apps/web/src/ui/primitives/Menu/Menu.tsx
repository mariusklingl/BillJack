import { ContextMenu as RadixContextMenu, DropdownMenu as RadixDropdown } from 'radix-ui';
import { Check } from 'lucide-react';
import { createContext, useContext, useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { listGroupTitle, listItem, listSeparator, listSurface } from '../../lib/listbox.ts';
import { toAriaKeyShortcuts } from '../Kbd/index.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';
import { Kbd, KbdGroup } from '../Kbd/index.ts';

// One level, no submenus. Actions, plus a radio group for a state that is switched here (a value
// to be filled in goes to Select/Combobox). Two openers share the
// same surface and items: Menu (a button) and ContextMenu (right click on a row).

type Kind = 'dropdown' | 'context';
const KindContext = createContext<Kind>('dropdown');

const menuSurface = cn(
  listSurface,
  'min-w-menu-min max-w-menu-max max-h-popup',
  'data-[state=closed]:animate-fade-out data-[state=open]:animate-rise-in',
);

export type MenuProps = {
  /** The opening element (a Button); it gets `aria-haspopup="menu"` and `aria-expanded`. */
  trigger: ReactNode;
  /** Edge of the trigger the menu lines up with. */
  align?: 'start' | 'end';
  /** Side of the trigger the menu opens on; it flips when there is no room. */
  side?: 'top' | 'right' | 'bottom' | 'left';
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
};

/** A list of actions below a button. Radix DropdownMenu: ↓/↵/Space open, ↑↓ Home End move, Esc closes. */
export function Menu({ trigger, align = 'end', side = 'bottom', children, ...root }: MenuProps) {
  return (
    <KindContext value="dropdown">
      <RadixDropdown.Root {...root}>
        <RadixDropdown.Trigger asChild>{trigger}</RadixDropdown.Trigger>
        <RadixDropdown.Portal>
          <RadixDropdown.Content
            align={align}
            side={side}
            sideOffset={4}
            collisionPadding={16}
            className={menuSurface}
          >
            {children}
          </RadixDropdown.Content>
        </RadixDropdown.Portal>
      </RadixDropdown.Root>
    </KindContext>
  );
}

export type ContextMenuProps = {
  /** The area that opens the menu on right click or long press (a table row). */
  children: ReactNode;
  /** The items. */
  menu: ReactNode;
};

/** The same menu on right click. The area must also offer the actions some other way (keyboard). */
export function ContextMenu({ children, menu }: ContextMenuProps) {
  return (
    <KindContext value="context">
      <RadixContextMenu.Root>
        <RadixContextMenu.Trigger asChild>{children}</RadixContextMenu.Trigger>
        <RadixContextMenu.Portal>
          <RadixContextMenu.Content collisionPadding={16} className={menuSurface}>
            {menu}
          </RadixContextMenu.Content>
        </RadixContextMenu.Portal>
      </RadixContextMenu.Root>
    </KindContext>
  );
}

export type MenuItemProps = Omit<ComponentProps<'div'>, 'onSelect' | 'children' | 'role'> & {
  children: ReactNode;
  /** Lucide icon (16). In one menu all items have one or none. */
  icon?: IconComponent;
  /** `"D"`, `"⌘K"` or a sequence `["G", "R"]`. Display only; registered globally elsewhere. */
  shortcut?: string | readonly string[];
  /** `critical` for destructive entries; they open a dialog, so their text ends with " …". */
  tone?: 'default' | 'critical';
  /** Cannot be triggered but stays reachable; then `hint` names the reason (a full sentence). */
  disabled?: boolean;
  /** Second line: the reason when disabled, otherwise a short explanation (sparingly). */
  hint?: ReactNode;
  onSelect?: (event: Event) => void;
};

function itemClassName({
  tone,
  disabled,
  hint,
}: Pick<MenuItemProps, 'tone' | 'disabled' | 'hint'>) {
  return cn(
    listItem,
    'py-1.5 data-[highlighted]:-outline-offset-2',
    hint && 'items-start',
    tone === 'critical' &&
      'text-status-critical hover:bg-critical-surface data-[highlighted]:bg-critical-surface',
    disabled &&
      'cursor-not-allowed text-disabled hover:bg-transparent data-[highlighted]:bg-transparent data-[highlighted]:font-regular',
  );
}

/** Icon, label with optional second line, shortcut: the inside of every item. */
function ItemBody({
  children,
  icon,
  shortcut,
  tone = 'default',
  disabled = false,
  hint,
  hintId,
}: Omit<MenuItemProps, 'onSelect'> & { hintId: string }) {
  return (
    <>
      {icon ? (
        <Icon
          icon={icon}
          className={cn(
            'flex-none',
            hint && 'mt-0.5',
            tone === 'critical'
              ? 'text-status-critical'
              : disabled
                ? 'text-disabled'
                : 'text-muted',
          )}
        />
      ) : null}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{children}</span>
        {hint ? (
          <span id={hintId} className="text-meta text-hint">
            {hint}
          </span>
        ) : null}
      </span>
      {shortcut !== undefined ? (
        <span className="ms-4 flex-none" aria-hidden="true">
          {typeof shortcut === 'string' ? (
            <Kbd disabled={disabled}>{shortcut}</Kbd>
          ) : (
            <KbdGroup keys={shortcut} mode="sequence" />
          )}
        </span>
      ) : null}
    </>
  );
}

function MenuItem({ onSelect, className, ...props }: MenuItemProps) {
  const kind = useContext(KindContext);
  const Item = kind === 'context' ? RadixContextMenu.Item : RadixDropdown.Item;
  const hintId = useId();
  const { children, icon, shortcut, tone, disabled = false, hint, ...rest } = props;
  return (
    <Item
      {...rest}
      // Not Radix `disabled`: that skips the item with the arrow keys and hides the reason.
      aria-disabled={disabled || undefined}
      aria-describedby={hint ? hintId : undefined}
      aria-keyshortcuts={typeof shortcut === 'string' ? toAriaKeyShortcuts(shortcut) : undefined}
      onSelect={(event) => {
        if (disabled) {
          event.preventDefault();
          return;
        }
        onSelect?.(event);
      }}
      className={cn(itemClassName({ tone, disabled, hint }), className)}
    >
      <ItemBody
        icon={icon}
        shortcut={shortcut}
        tone={tone}
        disabled={disabled}
        hint={hint}
        hintId={hintId}
      >
        {children}
      </ItemBody>
    </Item>
  );
}

/** The look of one item in the flow (gallery): `highlighted` = keyboard position, `hovered` = pointer. */
export function MenuItemStatic({
  highlighted = false,
  hovered = false,
  checked,
  ...props
}: Omit<MenuItemProps, 'onSelect'> & {
  highlighted?: boolean;
  hovered?: boolean;
  /** Set = a radio entry (`Menu.RadioItem`): shows the tick when true. */
  checked?: boolean;
}) {
  const hintId = useId();
  const radio = checked !== undefined;
  return (
    <div
      role={radio ? 'menuitemradio' : 'menuitem'}
      aria-checked={radio ? checked : undefined}
      aria-disabled={props.disabled || undefined}
      data-highlighted={highlighted ? '' : undefined}
      className={cn(
        itemClassName(props),
        hovered && (props.tone === 'critical' ? 'bg-critical-surface' : 'bg-surface-hover'),
      )}
    >
      {radio ? (
        <span className="inline-flex size-icon flex-none items-center justify-center">
          {checked ? <Icon icon={Check} className="text-muted" /> : null}
        </span>
      ) : null}
      <ItemBody {...props} hintId={hintId} />
    </div>
  );
}

/** The surface of a menu in the flow (gallery). */
export function MenuStatic({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div
      role="menu"
      aria-label={label}
      className={cn(listSurface, 'static min-w-menu-min max-w-menu-max')}
    >
      {children}
    </div>
  );
}

function MenuGroup({ label, children }: { label: string; children: ReactNode }) {
  const kind = useContext(KindContext);
  const Group = kind === 'context' ? RadixContextMenu.Group : RadixDropdown.Group;
  const id = useId();
  return (
    <Group aria-labelledby={id}>
      <div id={id} className={listGroupTitle}>
        {label}
      </div>
      {children}
    </Group>
  );
}

export type MenuRadioGroupProps = {
  /** The value of the chosen entry. */
  value: string;
  onValueChange: (value: string) => void;
  /** Names the group for screen readers (the chosen workspace, the density …). */
  label: string;
  children: ReactNode;
};

/** Entries of which exactly one is chosen (a workspace, a view). Use it for a state, not an action. */
function MenuRadioGroup({ value, onValueChange, label, children }: MenuRadioGroupProps) {
  const kind = useContext(KindContext);
  const Group = kind === 'context' ? RadixContextMenu.RadioGroup : RadixDropdown.RadioGroup;
  return (
    <Group value={value} onValueChange={onValueChange} aria-label={label}>
      {children}
    </Group>
  );
}

export type MenuRadioItemProps = Omit<
  ComponentProps<'div'>,
  'onSelect' | 'children' | 'role' | 'value'
> & {
  children: ReactNode;
  /** Identifies the entry in the group's `value`. */
  value: string;
  onSelect?: (event: Event) => void;
};

/** One choice in a `Menu.RadioGroup`: `role="menuitemradio"`, `aria-checked`, a tick when chosen. */
function MenuRadioItem({ children, className, ...rest }: MenuRadioItemProps) {
  const kind = useContext(KindContext);
  const Item = kind === 'context' ? RadixContextMenu.RadioItem : RadixDropdown.RadioItem;
  const Indicator =
    kind === 'context' ? RadixContextMenu.ItemIndicator : RadixDropdown.ItemIndicator;
  return (
    <Item {...rest} className={cn(itemClassName({}), className)}>
      <span className="inline-flex size-icon flex-none items-center justify-center">
        <Indicator>
          <Icon icon={Check} className="text-muted" />
        </Indicator>
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate">{children}</span>
      </span>
    </Item>
  );
}

function MenuSeparator() {
  const kind = useContext(KindContext);
  const Separator = kind === 'context' ? RadixContextMenu.Separator : RadixDropdown.Separator;
  return <Separator className={listSeparator} />;
}

Menu.Item = MenuItem;
Menu.Group = MenuGroup;
Menu.RadioGroup = MenuRadioGroup;
Menu.RadioItem = MenuRadioItem;
Menu.Separator = MenuSeparator;
