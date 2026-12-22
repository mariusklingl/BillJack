import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';

export type ListPageProps = Omit<ComponentProps<'div'>, 'children'> & {
  /** `PageHeader`: title, key figures, one main action top right. */
  header: ReactNode;
  /** Status `Tabs` with counts. Replaced by `bulk` while rows are selected. */
  tabs?: ReactNode;
  /**
   * Search (`w-search-field`) and filter button in one row right of the tabs; the row wraps only
   * on a narrow screen, and then the whole row goes below the tabs. Every field here needs a
   * width of its own (`w-search-field`, `w-date-range`): a field without one stretches to the
   * row and squeezes its neighbours.
   */
  filters?: ReactNode;
  /** Bulk actions; replaces `tabs` and `filters` while rows are selected. */
  bulk?: ReactNode;
  /** `DataTable` (with sum and pagination) or an empty state. */
  table: ReactNode;
};

/**
 * Page type "list": everything of one kind at a glance, filtered, sorted, one main action at the
 * top right. Only the arrangement; the slots bring their own look.
 */
export function ListPage({
  header,
  tabs,
  filters,
  bulk,
  table,
  className,
  ...rest
}: ListPageProps) {
  const toolbar = bulk ? (
    <div className="text-meta flex min-h-control flex-wrap items-center gap-x-3 gap-y-2 text-muted">
      {bulk}
    </div>
  ) : tabs || filters ? (
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      {tabs ? <div className="min-w-0 flex-auto">{tabs}</div> : null}
      {filters ? (
        <div className="flex max-w-full flex-none items-center gap-2 max-narrow:flex-wrap">
          {filters}
        </div>
      ) : null}
    </div>
  ) : null;
  return (
    <div {...rest} className={cn('flex min-w-0 flex-col gap-6 max-narrow:gap-4', className)}>
      {header}
      {toolbar}
      <div className="min-w-0">{table}</div>
    </div>
  );
}
