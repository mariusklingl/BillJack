import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export type WorkbenchPageProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `PageHeader variant="workbench"`: progress and keyboard bar, no main action. */
  header: ReactNode;
  /** `Tabs` with counts (Offen 8 · Erledigt 6 · Alle 14). */
  filters?: ReactNode;
  /** The queue: `DataTable density="compact"` with a current row. */
  queue: ReactNode;
  /** The current element: a `Card` with the suggestion and the main action. */
  panel: ReactNode;
  /**
   * Below 768 px the panel is not shown; the caller opens it as a full-screen sheet when a row is
   * tapped. This slot carries the hint "Mehr Möglichkeiten am größeren Bildschirm."
   */
  narrowHint?: ReactNode;
};

/**
 * Page type "workbench": work through a queue quickly. Queue left, current element right, all by
 * keyboard. The main action is in the suggestion card, not in the header.
 */
export function WorkbenchPage({
  header,
  filters,
  queue,
  panel,
  narrowHint,
  className,
  ...rest
}: WorkbenchPageProps) {
  return (
    <div {...rest} className={cn('flex min-w-0 flex-col gap-6 max-narrow:gap-4', className)}>
      {header}
      <div className="flex flex-wrap items-start gap-x-8 gap-y-6">
        <div className="flex min-w-0 shrink grow basis-column-primary-min flex-col gap-3">
          {filters}
          {queue}
          {narrowHint ? <div className="narrow:hidden">{narrowHint}</div> : null}
        </div>
        <div className="sticky top-7 min-w-0 shrink grow basis-column-secondary-min max-narrow:hidden">
          {panel}
        </div>
      </div>
    </div>
  );
}
