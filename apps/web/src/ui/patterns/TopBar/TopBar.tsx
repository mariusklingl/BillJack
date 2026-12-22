import { Menu as MenuIcon } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { IconButton } from '../../primitives/Button/index.ts';

// The bar above the page content. Left: the button that opens the navigation (drawer on narrow
// screens) and the title; right: actions. Spec: components/TopBar.

export type TopBarProps = Omit<ComponentProps<'header'>, 'title'> & {
  /** Is the navigation open? Set on narrow screens; `aria-expanded` follows it. */
  navOpen?: boolean;
  /** Set = shows the navigation button. */
  onNavToggle?: () => void;
  navLabel?: string;
  /** Id of the element the button opens (the drawer). */
  navControls?: string;
  /** The current place ("Rechnungen"). */
  title?: ReactNode;
  /** Right side: search button, help. */
  children?: ReactNode;
};

export function TopBar({
  navOpen = false,
  onNavToggle,
  navLabel = 'Navigation öffnen',
  navControls,
  title,
  className,
  children,
  ...rest
}: TopBarProps) {
  return (
    <header
      {...rest}
      className={cn(
        'flex h-14 flex-none items-center gap-3 border-b-hairline border-line bg-surface px-6 max-narrow:px-3',
        className,
      )}
    >
      {onNavToggle ? (
        <IconButton
          variant="quiet"
          icon={MenuIcon}
          label={navLabel}
          aria-expanded={navOpen}
          aria-controls={navControls}
          aria-haspopup="dialog"
          onClick={onNavToggle}
        />
      ) : null}
      <div className="text-body min-w-0 flex-1 truncate font-semibold text-default">{title}</div>
      <div className="flex flex-none items-center gap-2">{children}</div>
    </header>
  );
}
