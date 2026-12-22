import { Tooltip as RadixTooltip } from 'radix-ui';
import { createContext, useContext, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Kbd, KbdGroup } from '../Kbd/index.ts';

/** First tooltip opens after 500 ms (`duration-tooltip-delay`); a neighbour right after, at once. */
const DELAY_MS = 500;
const SKIP_DELAY_MS = 300;

const ProviderPresent = createContext(false);

/** Once in the app shell, so neighbouring tooltips open without delay. Tooltip works without it. */
export function TooltipProvider({ children }: { children: ReactNode }) {
  return (
    <ProviderPresent value>
      <RadixTooltip.Provider delayDuration={DELAY_MS} skipDelayDuration={SKIP_DELAY_MS}>
        {children}
      </RadixTooltip.Provider>
    </ProviderPresent>
  );
}

export type TooltipBubbleProps = {
  content: ReactNode;
  /** Second, quieter line: the reason or the date. */
  sub?: ReactNode;
  /** One key ("J", "⌘P") or a sequence (["G", "R"]). */
  shortcut?: string | readonly string[];
  className?: string;
};

/** The look of a tooltip, without the floating logic (the gallery shows it in the flow). */
export function TooltipBubble({ content, sub, shortcut, className }: TooltipBubbleProps) {
  const keys =
    shortcut === undefined ? null : typeof shortcut === 'string' ? (
      <Kbd>{shortcut}</Kbd>
    ) : (
      <KbdGroup keys={shortcut} mode="sequence" />
    );
  return (
    <div
      className={cn(
        'text-meta max-w-tooltip-max rounded-control border-hairline border-line bg-surface-raised px-2 py-1 text-default shadow-overlay',
        sub ? 'flex flex-col gap-0.5' : 'flex items-center gap-2',
        className,
      )}
    >
      {sub ? (
        <>
          <span>{content}</span>
          <span className="text-muted">{sub}</span>
        </>
      ) : (
        <>
          <span>{content}</span>
          {keys}
        </>
      )}
    </div>
  );
}

export type TooltipProps = TooltipBubbleProps & {
  side?: 'bottom' | 'top' | 'right' | 'left';
  /** The trigger: a Button, the lock, a shortcut. It must be focusable. */
  children: ReactNode;
};

/**
 * Adds what is missing to a trigger: a shortcut or a reason. It never repeats the visible label
 * and never holds anything needed to continue (it does not appear on touch devices).
 * An icon button still needs its own `aria-label`; the tooltip is the description.
 */
export function Tooltip({
  content,
  sub,
  shortcut,
  side = 'bottom',
  className,
  children,
}: TooltipProps) {
  const inProvider = useContext(ProviderPresent);
  const tooltip = (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          className="z-tooltip data-[state=closed]:animate-fade-out data-[state=delayed-open]:animate-fade-in data-[state=instant-open]:animate-fade-in"
        >
          <TooltipBubble content={content} sub={sub} shortcut={shortcut} className={className} />
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
  if (inProvider) return tooltip;
  return (
    <RadixTooltip.Provider delayDuration={DELAY_MS} skipDelayDuration={SKIP_DELAY_MS}>
      {tooltip}
    </RadixTooltip.Provider>
  );
}
