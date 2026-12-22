import { ChevronLeft, ChevronRight, EyeOff } from 'lucide-react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Button, IconButton } from '../../primitives/Button/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { dataTableText } from './DataTable.messages.ts';
import type { DataTableColumn } from './types.ts';

export type DataTablePaginationProps = Omit<ComponentProps<'nav'>, 'children' | 'onChange'> & {
  /** 1-based. */
  page: number;
  pageSize: number;
  total: number;
  /** Plural noun for the range text: "Rechnungen". */
  what: string;
  /** Added to the range text: "1 ausgewählt". */
  selectedCount?: number;
  onPageChange: (page: number) => void;
};

/** `1 · 2 · 3 … 6`: first, last and the neighbours of the current page. */
export function pageItems(current: number, count: number): readonly (number | 'gap')[] {
  const wanted = new Set([1, 2, 3, count, current - 1, current, current + 1]);
  const pages = [...wanted].filter((page) => page >= 1 && page <= count).sort((a, b) => a - b);
  const items: (number | 'gap')[] = [];
  pages.forEach((page, index) => {
    const before = pages[index - 1];
    if (before !== undefined && page - before > 1) items.push('gap');
    items.push(page);
  });
  return items;
}

/** The range, selection count and page buttons under a table. The caller holds the page. */
export function DataTablePagination({
  page,
  pageSize,
  total,
  what,
  selectedCount,
  onPageChange,
  className,
  ...rest
}: DataTablePaginationProps) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav
      aria-label={dataTableText('pages')}
      {...rest}
      className={cn(
        'text-meta flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4 text-muted',
        className,
      )}
    >
      <span>
        {dataTableText('range', { from, to, total, what })}
        {selectedCount ? ` · ${dataTableText('selected', { count: selectedCount })}` : ''}
      </span>
      <span className="inline-flex items-center gap-1">
        <IconButton
          size="sm"
          icon={ChevronLeft}
          label={dataTableText('previousPage')}
          disabled={page <= 1}
          onClick={() => {
            onPageChange(page - 1);
          }}
        />
        {pageItems(page, count).map((item, index) =>
          item === 'gap' ? (
            <span key={`gap-${String(index)}`} aria-hidden="true">
              …
            </span>
          ) : (
            <Button
              key={item}
              variant="quiet"
              size="sm"
              aria-label={dataTableText('pageN', { page: item })}
              aria-current={item === page ? 'page' : undefined}
              className={cn(
                'min-w-control-sm text-center text-default',
                item === page && 'bg-surface-selected',
              )}
              onClick={() => {
                onPageChange(item);
              }}
            >
              {item}
            </Button>
          ),
        )}
        <IconButton
          size="sm"
          icon={ChevronRight}
          label={dataTableText('nextPage')}
          disabled={page >= count}
          onClick={() => {
            onPageChange(page + 1);
          }}
        />
      </span>
    </nav>
  );
}

export type DataTableNoteProps = Omit<ComponentProps<'div'>, 'children'> & {
  icon?: typeof EyeOff;
  children: ReactNode;
};

/** A quiet line under the table: "6 erledigte ausgeblendet · anzeigen". */
export function DataTableNote({ icon = EyeOff, className, children, ...rest }: DataTableNoteProps) {
  return (
    <div
      {...rest}
      className={cn(
        'text-meta flex flex-wrap items-center gap-1.5 border-t-hairline border-line pt-3 text-muted',
        className,
      )}
    >
      <Icon icon={icon} size="sm" className="text-hint" />
      {children}
    </div>
  );
}

/** "6 erledigte ausgeblendet · anzeigen" – the standard note of a work queue. */
export function DataTableHiddenNote({ count, onShow }: { count: number; onShow: () => void }) {
  return (
    <DataTableNote>
      <span>{dataTableText('hiddenDone', { count })}</span>
      <Button variant="link" onClick={onShow}>
        {dataTableText('show')}
      </Button>
    </DataTableNote>
  );
}

export type DataTableStackProps<T> = Omit<ComponentProps<'ul'>, 'children'> & {
  /** Names the list: "Belege, Entwurf und offen". */
  label: string;
  columns: readonly DataTableColumn<T>[];
  data: readonly T[];
  getRowId: (row: T) => string;
  /** Where the whole row leads; the lead value becomes the link. */
  rowHref: (row: T) => string;
  /** The text of the link when the lead cell is not text; defaults to nothing (the cell is used). */
  rowLabel?: (row: T) => string;
};

/**
 * The list form of a table under 768 px: lead value + amount, a meta line, a foot with badge or
 * link. Built from `columns[].stack`; the whole row is the link, buttons in the foot stay tab stops.
 */
export function DataTableStack<T>({
  label,
  columns,
  data,
  getRowId,
  rowHref,
  rowLabel,
  className,
  ...rest
}: DataTableStackProps<T>) {
  const role = (stack: NonNullable<DataTableColumn<T>['stack']>) =>
    columns.filter((column) => column.stack === stack);
  const [lead] = role('lead');
  const [amount] = role('amount');
  const meta = role('meta');
  const foot = role('foot');
  return (
    <ul
      aria-label={label}
      data-density="compact"
      {...rest}
      className={cn('group/dt m-0 flex list-none flex-col p-0', className)}
    >
      {data.map((row) => (
        <li
          key={getRowId(row)}
          className="relative flex flex-col gap-1.5 border-b-hairline border-line py-3 last:border-b-0 hover:bg-surface-hover focus-within:-outline-offset-2 focus-within:outline-2 focus-within:outline-focus"
        >
          <span className="flex items-start justify-between gap-3">
            <a
              href={rowHref(row)}
              aria-label={rowLabel?.(row)}
              className="min-w-0 font-semibold text-default no-underline after:absolute after:inset-0 focus-visible:outline-none"
            >
              {lead?.cell(row)}
            </a>
            {amount ? <span className="flex-none">{amount.cell(row)}</span> : null}
          </span>
          {meta.length > 0 ? (
            <span className="text-meta text-muted">
              {meta.map((column, index) => (
                <span key={column.key}>
                  {index > 0 ? ' · ' : null}
                  {column.cell(row)}
                </span>
              ))}
            </span>
          ) : null}
          {foot.length > 0 ? (
            <span className="relative flex flex-wrap items-center gap-2">
              {foot.map((column) => (
                <span key={column.key}>{column.cell(row)}</span>
              ))}
            </span>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/** "Mehr laden" under the stacked list; the page is the whole list so far. */
export function DataTableLoadMore({
  onLoadMore,
  loading,
}: {
  onLoadMore: () => void;
  loading?: boolean;
}) {
  return (
    <div className="flex justify-center pt-4">
      <Button loading={loading} onClick={onLoadMore}>
        {dataTableText('loadMore')}
      </Button>
    </div>
  );
}
