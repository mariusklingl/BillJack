import { X } from 'lucide-react';
import { Popover as RadixPopover } from 'radix-ui';
import { createContext, useContext, useId, type ComponentProps, type ReactNode } from 'react';
import { uiText } from '../../i18n/de.ts';
import { cn } from '../../lib/cn.ts';
import { IconButton } from '../Button/index.ts';

/** True inside PopoverContent: the close button of the head then closes the real popover. */
const InsideContent = createContext(false);

/** Root: `open` / `defaultOpen` / `onOpenChange` as Radix. Not modal: focus is not trapped. */
export function Popover(props: ComponentProps<typeof RadixPopover.Root>) {
  return <RadixPopover.Root {...props} />;
}

/** The element that opens the popover (usually a Button). */
export const PopoverTrigger = RadixPopover.Trigger;

/** Closes the popover (a "Zurücksetzen" / "Anwenden" button inside it). */
export const PopoverClose = RadixPopover.Close;

export type PopoverPanelProps = Omit<ComponentProps<'div'>, 'title'> & {
  /** One or two words; adds a head with a close button. */
  title?: string;
  /** Actions at the right: `quiet` "Zurücksetzen" + `primary` "Anwenden". */
  footer?: ReactNode;
  /** `fixed` (460) or `auto` (by content, at least the menu width). */
  width?: 'fixed' | 'auto';
  /** Called by the close button in the head. */
  onClose?: () => void;
};

/** The look of a popover without the floating logic (the gallery shows it in the flow). */
export function PopoverPanel({
  title,
  footer,
  width = 'fixed',
  onClose,
  className,
  children,
  ...rest
}: PopoverPanelProps) {
  const titleId = useId();
  const inside = useContext(InsideContent);
  const closeButton = (
    <IconButton variant="quiet" size="sm" icon={X} label={uiText('close')} onClick={onClose} />
  );
  return (
    <div
      {...rest}
      role={title ? 'dialog' : rest.role}
      aria-labelledby={title ? titleId : rest['aria-labelledby']}
      className={cn(
        'z-popover flex max-h-popup max-w-popup flex-col overflow-hidden rounded-panel border-hairline border-line bg-surface-raised text-body text-default shadow-overlay',
        width === 'fixed' ? 'w-popover' : 'min-w-menu-min',
        className,
      )}
    >
      {title ? (
        <div className="flex items-center justify-between gap-2 px-4 pt-3">
          <h2 id={titleId} className="text-subsection">
            {title}
          </h2>
          {inside ? <RadixPopover.Close asChild>{closeButton}</RadixPopover.Close> : closeButton}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
      {footer ? (
        <div className="flex items-center justify-end gap-2 border-t-hairline border-line px-4 py-3">
          {footer}
        </div>
      ) : null}
    </div>
  );
}

export type PopoverContentProps = Omit<PopoverPanelProps, 'onClose'> & {
  /** Which edge of the trigger the popover lines up with. */
  align?: 'start' | 'end';
};

/** The popover itself, in a portal, opening below the trigger (turns upward when there is no room). */
export function PopoverContent({ align = 'start', ...panel }: PopoverContentProps) {
  return (
    <InsideContent value>
      <RadixPopover.Portal>
        <RadixPopover.Content
          side="bottom"
          align={align}
          sideOffset={4}
          collisionPadding={16}
          asChild
        >
          <PopoverPanel
            {...panel}
            className={cn(
              'data-[state=closed]:animate-fade-out data-[state=open]:animate-rise-in',
              panel.className,
            )}
          />
        </RadixPopover.Content>
      </RadixPopover.Portal>
    </InsideContent>
  );
}
