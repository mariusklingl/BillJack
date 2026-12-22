import { Tabs as RadixTabs } from 'radix-ui';
import type { ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Badge } from '../Badge/index.ts';
import { Icon, type IconComponent } from '../Icon/index.ts';

export type TabItem = {
  value: string;
  /** One or two words, a noun or a state. "Alle" comes last. */
  label: string;
  /** A number makes it a status tab: how many entries it holds (0 stays active and shows "0"). */
  count?: number;
  /** `critical` for "Überfällig". */
  countTone?: 'neutral' | 'critical';
  /** Names the count for screen readers: "8 Belege". */
  countLabel?: string;
  icon?: IconComponent;
  /** Only when empty and pointless; a status tab with 0 stays enabled. */
  disabled?: boolean;
};

export type TabsProps = {
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  /** Meta or a secondary action at the right end of the bar. */
  aside?: ReactNode;
  /** Name of the tab list. */
  'aria-label'?: string;
  className?: string;
  /** `TabsPanel`s, one per value. Omit for status tabs that filter a list below. */
  children?: ReactNode;
};

/**
 * Page tabs (parts of a page) and status tabs (filter a list, with counts) are one block. Radix
 * Tabs, automatic activation: one tab stop, ←/→ switch, Home/End jump, Tab goes into the content.
 */
export function Tabs({
  items,
  value,
  defaultValue,
  onValueChange,
  aside,
  className,
  children,
  'aria-label': ariaLabel,
}: TabsProps) {
  return (
    <RadixTabs.Root
      {...(value === undefined ? { defaultValue: defaultValue ?? items[0]?.value } : { value })}
      {...(onValueChange ? { onValueChange } : {})}
      className={className}
    >
      <div className="flex items-end justify-between gap-4 border-b-hairline border-line">
        <RadixTabs.List aria-label={ariaLabel} className="flex gap-6">
          {items.map((item) => (
            <RadixTabs.Trigger
              key={item.value}
              value={item.value}
              disabled={item.disabled}
              // Status tabs filter a list below and have no panels: nothing to point `aria-controls` at.
              {...(children ? {} : { 'aria-controls': undefined })}
              className={cn(
                'text-button -mb-px inline-flex h-control items-center gap-2 border-b-tab border-transparent bg-transparent p-0 text-muted',
                'cursor-pointer transition-colors duration-hover ease-move hover:border-line-strong hover:text-default',
                'data-[state=active]:border-accent data-[state=active]:text-default',
                'disabled:cursor-not-allowed disabled:text-disabled disabled:hover:border-transparent',
              )}
            >
              {item.icon ? <Icon icon={item.icon} /> : null}
              {item.label}
              {item.count !== undefined ? (
                <Badge
                  variant="count"
                  tone={item.countTone ?? 'neutral'}
                  aria-label={item.countLabel ?? String(item.count)}
                >
                  {item.count}
                </Badge>
              ) : null}
            </RadixTabs.Trigger>
          ))}
        </RadixTabs.List>
        {aside ? (
          <div className="text-meta flex h-control items-center gap-2 text-muted">{aside}</div>
        ) : null}
      </div>
      {children}
    </RadixTabs.Root>
  );
}

/** The content of one tab. */
export function TabsPanel({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <RadixTabs.Content value={value} className={cn('pt-6 outline-none', className)}>
      {children}
    </RadixTabs.Content>
  );
}
