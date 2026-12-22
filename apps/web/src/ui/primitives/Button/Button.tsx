import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import { Slot, Toggle } from 'radix-ui';
import type { ComponentProps, MouseEvent, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';
import { Kbd, toAriaKeyShortcuts } from '../Kbd/index.ts';

// The design system's Button has nine props. Here it is three building blocks that share these
// classes: Button (text, optional icon and shortcut), IconButton (icon only, name required) and
// ToggleButton (holds a state). ButtonSplit composes two of them (see ButtonSplit.tsx).
//
// Measures (components/Button/styles.css): height 36 (sm 32), padding 14 (sm 10, quiet 8),
// radius 4, gap 8, text-button, hairline border. Focus comes from base.css, never from here.
export const buttonVariants = cva(
  [
    'group/button relative inline-flex items-center justify-center gap-2 align-middle whitespace-nowrap select-none',
    'h-control rounded-control border-hairline text-button px-3.5 no-underline',
    'cursor-pointer border-transparent bg-transparent text-default',
    'transition-colors duration-hover ease-move',
    'aria-busy:cursor-progress',
    'disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-disabled disabled:text-disabled',
    'aria-disabled:cursor-not-allowed aria-disabled:border-line aria-disabled:bg-surface-disabled aria-disabled:text-disabled',
  ],
  {
    variants: {
      variant: {
        primary: [
          'border-accent bg-accent text-on-accent',
          'hover:border-accent-hover hover:bg-accent-hover',
          'active:border-accent-pressed active:bg-accent-pressed',
        ],
        secondary: [
          'border-line-strong bg-surface-raised text-default',
          'hover:bg-surface-hover',
          'active:border-line-field active:bg-surface-hover',
        ],
        quiet: [
          'px-2 text-accent-text',
          'hover:bg-surface-hover',
          'active:border-line-strong active:bg-surface-hover',
          'disabled:border-transparent disabled:bg-transparent',
          'aria-disabled:border-transparent aria-disabled:bg-transparent',
        ],
        critical: [
          'border-line-strong bg-transparent text-status-critical',
          'hover:border-status-critical-line hover:bg-critical-surface',
          'active:border-status-critical active:bg-critical-surface',
        ],
        // A text action without frame and height ("Anschrift bearbeiten").
        link: [
          'h-auto gap-1 rounded-badge border-0 p-0 text-accent-text',
          'hover:underline hover:decoration-1 hover:underline-offset-2',
          'active:text-default',
          'disabled:border-transparent disabled:bg-transparent disabled:no-underline',
          'aria-disabled:border-transparent aria-disabled:bg-transparent aria-disabled:no-underline',
        ],
        // Holds a state (aria-pressed): quiet, muted when off, accent and filled icon when on.
        toggle: [
          'px-2 text-muted',
          'hover:bg-surface-hover hover:text-default',
          'active:border-line-strong active:bg-surface-hover',
          'aria-pressed:text-accent-text',
          'disabled:border-transparent disabled:bg-transparent',
        ],
      },
      size: { md: '', sm: 'h-control-sm px-2.5' },
      iconOnly: {
        true: 'w-control px-0',
        false: '',
      },
    },
    compoundVariants: [
      { variant: 'quiet', size: 'sm', class: 'px-1.5' },
      { variant: 'toggle', size: 'sm', class: 'px-1.5' },
      { variant: 'link', size: 'sm', class: 'h-auto px-0' },
      { iconOnly: true, size: 'sm', class: 'w-control-sm px-0' },
    ],
    defaultVariants: { variant: 'secondary', size: 'md', iconOnly: false },
  },
);

type ButtonVariantProps = VariantProps<typeof buttonVariants>;
export type ButtonVariant = NonNullable<ButtonVariantProps['variant']>;
export type ButtonSize = NonNullable<ButtonVariantProps['size']>;

/** Shared props of Button and IconButton: what is drawn next to / instead of the text. */
type ButtonLookProps = {
  /** Icon before the text (Lucide, 16 px). */
  icon?: IconComponent;
  /** Shortcut as text: `N`, `⌘↵`. Only a display; the shortcut itself is registered globally. */
  shortcut?: string;
  /** Shows a spinner, announces `aria-busy` and does not trigger again. */
  loading?: boolean;
};

export type ButtonProps = Omit<ComponentProps<'button'>, 'children'> &
  ButtonLookProps & {
    variant?: Exclude<ButtonVariant, 'toggle'>;
    size?: ButtonSize;
    /** Renders the child (for example an `<a href>`) with the look of a button. */
    asChild?: boolean;
    children: ReactNode;
  };

function guardLoading(loading: boolean | undefined, onClick: ButtonProps['onClick']) {
  return (event: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };
}

function Spinner() {
  return <Icon icon={LoaderCircle} className="animate-spinner" />;
}

/** Triggers an action. One primary button per screen; see components/Button/README.md. */
export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  shortcut,
  loading = false,
  asChild = false,
  disabled,
  className,
  onClick,
  children,
  ...rest
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  const iconSize = variant === 'link' ? 'sm' : 'md';
  return (
    <Comp
      type={asChild ? undefined : 'button'}
      {...rest}
      disabled={disabled}
      aria-busy={loading || undefined}
      aria-keyshortcuts={shortcut ? toAriaKeyShortcuts(shortcut) : undefined}
      onClick={guardLoading(loading, onClick)}
      className={cn(buttonVariants({ variant, size }), className)}
    >
      {loading ? <Spinner /> : icon ? <Icon icon={icon} size={iconSize} /> : null}
      <Slot.Slottable>{children}</Slot.Slottable>
      {shortcut && !loading ? (
        <Kbd
          tone={variant === 'primary' ? 'on-accent' : 'default'}
          disabled={disabled}
          aria-hidden="true"
        >
          {shortcut}
        </Kbd>
      ) : null}
    </Comp>
  );
}

export type IconButtonProps = Omit<ComponentProps<'button'>, 'children' | 'aria-label'> &
  ButtonLookProps & {
    /** The icon is the only content; the name says verb and object ("Position entfernen"). */
    icon: IconComponent;
    /** Accessible name (required): it is the only text the button has. */
    label: string;
    variant?: Exclude<ButtonVariant, 'toggle' | 'link'>;
    size?: ButtonSize;
  };

/** A button with only an icon. With a shortcut it stays wider (icon and key, no text). */
export function IconButton({
  icon,
  label,
  variant = 'secondary',
  size = 'md',
  shortcut,
  loading = false,
  disabled,
  className,
  onClick,
  ...rest
}: IconButtonProps) {
  // With a visible key mark the name comes from hidden text instead of `aria-label`: the key mark
  // is decoration (`aria-hidden`), and an `aria-label` that differs from the visible text breaks
  // WCAG 2.5.3 (axe `label-content-name-mismatch`).
  const marked = shortcut !== undefined && !loading;
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled}
      aria-label={marked ? undefined : label}
      aria-busy={loading || undefined}
      aria-keyshortcuts={shortcut ? toAriaKeyShortcuts(shortcut) : undefined}
      onClick={guardLoading(loading, onClick)}
      className={cn(
        buttonVariants({ variant, size, iconOnly: true }),
        shortcut && 'w-auto px-2.5',
        className,
      )}
    >
      {loading ? <Spinner /> : <Icon icon={icon} />}
      {marked ? (
        <>
          <span className="sr-only">{label}</span>
          <Kbd disabled={disabled} aria-hidden="true">
            {shortcut}
          </Kbd>
        </>
      ) : null}
    </button>
  );
}

export type ToggleButtonProps = Omit<
  ComponentProps<typeof Toggle.Root>,
  'children' | 'aria-label' | 'pressed' | 'defaultPressed' | 'onPressedChange'
> & {
  pressed: boolean;
  onPressedChange: (pressed: boolean) => void;
  icon: IconComponent;
  /**
   * Accessible name, in the *current* state: "Bewirtung als Favorit merken" when off,
   * "Bewirtung aus den Favoriten nehmen" when on. The state is never only the fill.
   */
  label: string;
  /** Visible text next to the icon. Without it the button shows the icon only. */
  children?: ReactNode;
  size?: ButtonSize;
};

/** Holds a state on/off (favourite star). Not for views (SegmentedControl) or settings (Switch). */
export function ToggleButton({
  pressed,
  onPressedChange,
  icon,
  label,
  children,
  size = 'md',
  className,
  ...rest
}: ToggleButtonProps) {
  const iconOnly = children === undefined;
  return (
    <Toggle.Root
      {...rest}
      pressed={pressed}
      onPressedChange={onPressedChange}
      aria-label={label}
      className={cn(buttonVariants({ variant: 'toggle', size, iconOnly }), className)}
    >
      <Icon icon={icon} className="group-aria-pressed/button:fill-current" />
      {children}
    </Toggle.Root>
  );
}
