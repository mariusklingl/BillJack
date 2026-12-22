import { ChevronDown } from 'lucide-react';
import { Collapsible } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Icon } from '../Icon/index.ts';

// "Weitere Felder": hides what is rarely needed so that a form stays short. Not part of the
// design system's component list; it looks like the section heads of 10-formulare.md (capitals
// title in `hint`, hairline below) with a chevron. Radix Collapsible: the trigger is a button
// with `aria-expanded` and `aria-controls`; Enter and Space toggle.
//
// A field with an error must never stay hidden: open the disclosure (controlled `open`) when
// validation fails inside it.

export type DisclosureProps = Omit<ComponentProps<'button'>, 'title' | 'children' | 'type'> & {
  /** What is inside, as a noun phrase: "Weitere Felder", "Anschrift der Lieferung". */
  title: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Placement of the whole block from outside (`className` of the root). */
  rootClassName?: string;
  children: ReactNode;
};

/**
 * Native attributes and `ref` go to the trigger button; `className` styles the button,
 * `rootClassName` places the block.
 */
export function Disclosure({
  title,
  open,
  defaultOpen,
  onOpenChange,
  rootClassName,
  className,
  children,
  ...rest
}: DisclosureProps) {
  return (
    <Collapsible.Root
      {...(open === undefined ? { defaultOpen } : { open })}
      {...(onOpenChange ? { onOpenChange } : {})}
      className={cn('flex min-w-0 flex-col border-b-hairline border-line', rootClassName)}
    >
      <Collapsible.Trigger
        {...rest}
        className={cn(
          'group/disclosure flex w-full cursor-pointer items-center gap-1.5 rounded-badge border-0 bg-transparent py-3 text-start text-caps text-hint',
          'transition-colors duration-hover ease-move hover:text-default',
          'data-[force~=hover]:text-default',
          'disabled:cursor-not-allowed disabled:text-disabled disabled:hover:text-disabled',
          className,
        )}
      >
        <Icon
          icon={ChevronDown}
          size="sm"
          className="flex-none -rotate-90 transition-transform duration-confirm ease-confirm group-data-[state=open]/disclosure:rotate-0"
        />
        {title}
      </Collapsible.Trigger>
      <Collapsible.Content className="pt-1 pb-5">{children}</Collapsible.Content>
    </Collapsible.Root>
  );
}
