import { ChevronsLeft, ChevronsRight, Search } from 'lucide-react';
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  type ComponentProps,
  type ComponentType,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../../primitives/Icon/index.ts';
import { IconButton } from '../../primitives/Button/index.ts';
import { Kbd } from '../../primitives/Kbd/index.ts';
import { Tooltip } from '../../primitives/Tooltip/index.ts';

// The navigation column. A composition: Sidebar (frame, collapsed or not) with SidebarSearch,
// SidebarNav (items given as data) and SidebarAccount (the person at the bottom). It knows no
// router: links are rendered by the `linkComponent` the app injects. Spec: components/Sidebar.

const CollapsedContext = createContext(false);

export type SidebarProps = Omit<ComponentProps<'aside'>, 'children'> & {
  /** Icons only, 56 wide. */
  collapsed?: boolean;
  /** Set = shows the button that collapses and expands. */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** The word mark at the top (a link). */
  brand?: ReactNode;
  collapseLabel?: string;
  expandLabel?: string;
  children?: ReactNode;
};

export function Sidebar({
  collapsed = false,
  onCollapsedChange,
  brand,
  collapseLabel = 'Navigation einklappen',
  expandLabel = 'Navigation ausklappen',
  className,
  children,
  ...rest
}: SidebarProps) {
  return (
    <CollapsedContext value={collapsed}>
      <aside
        {...rest}
        data-collapsed={collapsed || undefined}
        className={cn(
          'flex h-full min-h-0 flex-none flex-col gap-3 border-e-hairline border-line bg-surface-nav py-3',
          collapsed ? 'w-sidebar-collapsed px-2' : 'w-sidebar px-3',
          className,
        )}
      >
        <div
          className={cn('flex items-center gap-2', collapsed ? 'flex-col' : 'justify-between px-1')}
        >
          {collapsed ? null : (
            <div className="text-section min-w-0 truncate text-default">{brand}</div>
          )}
          {onCollapsedChange ? (
            <IconButton
              variant="quiet"
              size="sm"
              icon={collapsed ? ChevronsRight : ChevronsLeft}
              label={collapsed ? expandLabel : collapseLabel}
              aria-expanded={!collapsed}
              onClick={() => {
                onCollapsedChange(!collapsed);
              }}
            />
          ) : null}
        </div>
        {children}
      </aside>
    </CollapsedContext>
  );
}

export function useSidebarCollapsed(): boolean {
  return useContext(CollapsedContext);
}

export type SidebarSearchProps = Omit<ComponentProps<'button'>, 'children'> & {
  /** What the button does ("Suchen und Befehle"). */
  label: string;
  /** Hint shown at the right: `"⌘K"`. */
  shortcut?: string;
  placeholder?: string;
};

/** Looks like a search field, is a button that opens the command palette. */
export function SidebarSearch({
  label,
  shortcut,
  placeholder,
  className,
  ...rest
}: SidebarSearchProps) {
  const collapsed = useSidebarCollapsed();
  const button = (
    <button
      type="button"
      aria-keyshortcuts={shortcut ? 'Control+K Meta+K' : undefined}
      {...rest}
      className={cn(
        'text-body flex h-control w-full cursor-pointer items-center gap-2 rounded-control border-hairline border-line-field bg-surface-field px-2.5 text-hint',
        'hover:bg-surface-hover',
        collapsed && 'justify-center px-0',
        className,
      )}
    >
      <Icon icon={Search} />
      <span className={collapsed ? 'sr-only' : 'min-w-0 flex-1 truncate text-start'}>
        {collapsed ? label : (placeholder ?? label)}
      </span>
      {collapsed || !shortcut ? null : <Kbd>{shortcut}</Kbd>}
    </button>
  );
  return collapsed ? (
    <Tooltip content={label} side="right">
      {button}
    </Tooltip>
  ) : (
    button
  );
}

export type SidebarLinkProps = {
  href: string;
  className: string;
  'aria-current'?: 'page';
  children: ReactNode;
};
export type SidebarItem = {
  id: string;
  label: string;
  icon: IconComponent;
  href: string;
  /** Path prefix that marks the item as current when it is not `href` (`/settings` for a link to `/settings/company`). */
  match?: string;
  /** Groups items under a small heading. */
  section?: string;
  children?: readonly { id: string; label: string; href: string }[];
};

export type SidebarNavProps = {
  /** Name of the landmark ("Hauptnavigation"). */
  label: string;
  items: readonly SidebarItem[];
  /** Path of the page shown; the item whose href it equals or lies under is current. */
  currentPath: string;
  /** Renders a link: the router's `Link`, adapted to these props. */
  linkComponent: ComponentType<SidebarLinkProps>;
  /** Headings of the sections by key. */
  sectionLabels?: Readonly<Record<string, string>>;
};

function isCurrent(href: string, path: string): boolean {
  if (href === '/') return path === '/';
  return path === href || path.startsWith(`${href}/`);
}

const itemClass =
  'text-body flex h-nav-item items-center gap-2.5 rounded-control px-2.5 text-default no-underline hover:bg-surface-hover aria-[current=page]:bg-surface-selected aria-[current=page]:font-semibold';
const subItemClass =
  'text-body flex h-nav-subitem items-center rounded-control ps-9 pe-2.5 text-muted no-underline hover:bg-surface-hover aria-[current=page]:font-semibold aria-[current=page]:text-default';

export function SidebarNav({
  label,
  items,
  currentPath,
  linkComponent: LinkComponent,
  sectionLabels,
}: SidebarNavProps) {
  const collapsed = useSidebarCollapsed();
  const sections = [...new Set(items.map((item) => item.section ?? ''))];
  // On a low screen the list scrolls: the entry of the current page stays in view.
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    const current = nav.current?.querySelector('[aria-current="page"]');
    if (current && typeof current.scrollIntoView === 'function') {
      current.scrollIntoView({ block: 'nearest' });
    }
  }, [currentPath]);
  return (
    <nav
      ref={nav}
      aria-label={label}
      className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto"
    >
      {sections.map((section) => (
        <div key={section} className="flex flex-col gap-0.5">
          {section && !collapsed ? (
            <p className="text-caps m-0 px-2.5 pb-1 text-hint">
              {sectionLabels?.[section] ?? section}
            </p>
          ) : null}
          <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {items
              .filter((item) => (item.section ?? '') === section)
              .map((item) => {
                const current = isCurrent(item.match ?? item.href, currentPath);
                const link = (
                  <LinkComponent
                    href={item.href}
                    className={cn(itemClass, collapsed && 'justify-center px-0')}
                    aria-current={current ? 'page' : undefined}
                  >
                    <Icon icon={item.icon} className="flex-none" />
                    {collapsed ? (
                      <span className="sr-only">{item.label}</span>
                    ) : (
                      <span className="truncate">{item.label}</span>
                    )}
                  </LinkComponent>
                );
                return (
                  <li key={item.id}>
                    {collapsed ? (
                      <Tooltip content={item.label} side="right">
                        {link}
                      </Tooltip>
                    ) : (
                      link
                    )}
                    {!collapsed && item.children && item.children.length > 0 && current ? (
                      <ul className="m-0 mt-0.5 flex list-none flex-col gap-0.5 p-0">
                        {item.children.map((child) => (
                          <li key={child.id}>
                            <LinkComponent
                              href={child.href}
                              className={subItemClass}
                              aria-current={isCurrent(child.href, currentPath) ? 'page' : undefined}
                            >
                              {child.label}
                            </LinkComponent>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export type SidebarAccountProps = Omit<ComponentProps<'button'>, 'children'> & {
  name: string;
  /** Second line: the workspace or the role. */
  detail?: string;
  initials: string;
};

/** The person at the bottom. A button: pass it as the trigger of a `Menu`. */
export function SidebarAccount({
  name,
  detail,
  initials,
  className,
  ref,
  ...rest
}: SidebarAccountProps) {
  const collapsed = useSidebarCollapsed();
  return (
    <button
      type="button"
      ref={ref}
      {...rest}
      className={cn(
        'flex w-full cursor-pointer items-center gap-2.5 rounded-control border-hairline border-transparent p-1.5 text-start hover:bg-surface-hover',
        collapsed && 'justify-center',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="text-meta-strong inline-flex size-avatar flex-none items-center justify-center rounded-badge bg-accent text-on-accent"
      >
        {initials}
      </span>
      {collapsed ? (
        <span className="sr-only">{name}</span>
      ) : (
        <span className="flex min-w-0 flex-col">
          <span className="text-body truncate font-semibold text-default">{name}</span>
          {detail ? <span className="text-meta truncate text-muted">{detail}</span> : null}
        </span>
      )}
    </button>
  );
}
