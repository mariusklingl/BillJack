import { ChevronDown } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button, IconButton, type ButtonProps, type IconButtonProps } from './Button.tsx';

// Two buttons side by side: the main action and a menu trigger. The classes round only the
// outer corners; the trigger sets its own overlap and, on a primary button, the divider line.
const SPLIT_PARTS = [
  '[&>*:first-child]:rounded-r-none',
  '[&>*:last-child]:rounded-l-none',
  // Keep a focused half above its neighbour so the whole ring shows.
  '[&>*:focus-visible]:z-10',
].join(' ');

export type ButtonSplitProps = ComponentProps<'div'> & {
  children: ReactNode;
};

/**
 * The main action plus a menu: `<ButtonSplit><ButtonSplit.Main/><ButtonSplit.Menu/></ButtonSplit>`.
 * Both halves take the same `variant`. The menu half opens a `Menu` (Radix `DropdownMenu.Trigger
 * asChild`) and is its own tab stop with `aria-haspopup="menu"`.
 */
export function ButtonSplit({ className, children, ...rest }: ButtonSplitProps) {
  return (
    <div
      {...rest}
      role="group"
      className={cn('inline-flex items-stretch align-middle', SPLIT_PARTS, className)}
    >
      {children}
    </div>
  );
}

function SplitMain(props: ButtonProps) {
  return <Button {...props} />;
}

export type SplitTriggerProps = Omit<IconButtonProps, 'icon'> & { icon?: IconButtonProps['icon'] };

/** The arrow half. Pass it as the trigger of a Menu (`asChild`). */
function SplitTrigger({
  variant = 'secondary',
  className,
  icon = ChevronDown,
  ...rest
}: SplitTriggerProps) {
  return (
    <IconButton
      aria-haspopup="menu"
      aria-expanded={false}
      {...rest}
      icon={icon}
      variant={variant}
      className={cn(
        'w-auto px-2',
        // On a primary button a line in the on-accent colour separates the halves.
        variant === 'primary' ? 'border-l-line-on-accent' : '-ml-px',
        className,
      )}
    />
  );
}

ButtonSplit.Main = SplitMain;
ButtonSplit.Trigger = SplitTrigger;
