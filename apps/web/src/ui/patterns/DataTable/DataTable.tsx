import {
  functionalUpdate,
  useTable,
  type ColumnDef,
  type Row,
  type RowData,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ChevronsUpDown, CircleAlert } from 'lucide-react';
import {
  Fragment,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';
import { Button } from '../../primitives/Button/index.ts';
import { Checkbox } from '../../primitives/Checkbox/index.ts';
import { features } from './features.ts';
import { BodyRow, cellBase, columnClasses, type RowHandlers } from './DataTableRow.tsx';
import { Icon } from '../../primitives/Icon/index.ts';
import { Skeleton, SkeletonStatus } from '../../primitives/Skeleton/index.ts';
import { dataTableText } from './DataTable.messages.ts';
import type {
  DataTableColumn,
  DataTableGroups,
  DataTableRowActions,
  DataTableRowProps,
  DataTableSelection,
  DataTableSort,
  DataTableState,
  DataTableTree,
} from './types.ts';

// Sorting and paging are *controlled*: the caller holds the state because the data will come page
// by page from the server, so there is no client-side sorting here (`manualSorting`).
const READY: DataTableState = { kind: 'ready' };
const SKELETON_WIDTHS = ['70%', '85%', '60%', '75%', '65%', '55%'] as const;

export type DataTableProps<T extends RowData> = Omit<ComponentProps<'div'>, 'children'> & {
  /** Names the table for screen readers ("Rechnungen"). */
  label: string;
  /** Keep this array stable (module scope or `useMemo`): the table recomputes when it changes. */
  columns: readonly DataTableColumn<T>[];
  /** Keep this array stable, too. */
  data: readonly T[];
  getRowId: (row: T) => string;
  /** `compact` (row 32, second line inline) for queues and long lists. */
  density?: 'normal' | 'compact';
  selection?: DataTableSelection<T>;
  sort?: DataTableSort;
  rowActions?: DataTableRowActions<T>;
  groups?: DataTableGroups<T>;
  tree?: DataTableTree<T>;
  state?: DataTableState;
  /** Makes rows keyboard-operable (↑ ↓ Home End, Enter) and clickable. */
  onRowOpen?: (row: T) => void;
  /** Attributes for a row (`id`); see `DataTableRowProps`. */
  rowProps?: (row: T) => DataTableRowProps;
  /** Under the table: `DataTablePagination`, `DataTableNote`. */
  children?: ReactNode;
};

/**
 * The one table of the product: lists, queues, positions, value tables. Hairline per row, caps
 * header, sum under a double line. Compose with `DataTablePagination` / `DataTableNote` below.
 */
export function DataTable<T extends RowData>({
  label,
  columns,
  data,
  getRowId,
  density = 'normal',
  selection,
  sort,
  rowActions,
  groups,
  tree,
  state = READY,
  onRowOpen,
  rowProps,
  className,
  children,
  ref,
  ...rest
}: DataTableProps<T>) {
  const uid = useId();
  const tableRef = useRef<HTMLTableElement>(null);
  const anchorRef = useRef<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);

  const multiple = selection?.mode === 'multiple';
  const single = selection?.mode === 'single';
  const selectedIds = selection?.selectedIds;
  const rowSelection = useMemo<RowSelectionState>(() => {
    const record: RowSelectionState = {};
    for (const id of selectedIds ?? []) record[id] = true;
    return record;
  }, [selectedIds]);
  const sorting = useMemo<SortingState>(
    () => (sort ? [{ id: sort.key, desc: sort.direction === 'desc' }] : []),
    [sort?.key, sort?.direction], // eslint-disable-line react-hooks/exhaustive-deps -- `sort` is rebuilt every render
  );

  const definitions = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((column) => ({
        id: column.key,
        // Sorting happens on the server; the table only needs an accessor to treat the column as sortable.
        accessorFn: () => null,
        header: column.header,
        cell: ({ row }) => column.cell(row.original),
        enableSorting: column.sortable === true,
        sortDescFirst: false,
      })),
    [columns],
  );
  const columnByKey = useMemo(
    () => new Map(columns.map((column) => [column.key, column])),
    [columns],
  );

  const table = useTable({
    features,
    columns: definitions,
    data,
    getRowId,
    state: { sorting, rowSelection },
    manualSorting: true,
    enableMultiSort: false,
    enableSortingRemoval: false,
    enableRowSelection: multiple,
    onSortingChange: (updater) => {
      const next = functionalUpdate(updater, sorting)[0];
      if (next && sort) sort.onChange({ key: next.id, direction: next.desc ? 'desc' : 'asc' });
    },
    onRowSelectionChange: (updater) => {
      selection?.onChange(Object.keys(functionalUpdate(updater, rowSelection)));
    },
  });

  const rows = table.getRowModel().rows;
  const sections = useMemo(() => {
    if (!groups) return [{ key: null, rows: [...rows] }];
    const buckets = new Map<string, Row<typeof features, T>[]>();
    for (const row of rows) {
      const key = groups.key(row.original);
      const bucket = buckets.get(key);
      if (bucket) bucket.push(row);
      else buckets.set(key, [row]);
    }
    return [...buckets].map(([key, bucketRows]) => ({ key, rows: bucketRows }));
  }, [rows, groups]);
  const displayed = sections.flatMap((section) => section.rows);

  const navigable = onRowOpen !== undefined || single;
  const currentId = single ? selectedIds?.[0] : undefined;
  const tabStopId =
    focusedId !== null && displayed.some((row) => row.id === focusedId)
      ? focusedId
      : currentId !== undefined && displayed.some((row) => row.id === currentId)
        ? currentId
        : displayed[0]?.id;

  const leadingCells = (multiple ? 1 : 0) + (single ? 1 : 0);
  const columnCount = columns.length + leadingCells + (rowActions ? 1 : 0);
  const hasFooter = columns.some((column) => column.footer !== undefined);
  const busy = state.kind === 'loading';
  const showRows = state.kind === 'ready' || state.kind === 'retry';

  function activate(row: Row<typeof features, T>) {
    if (single) selection.onChange([row.id]);
    onRowOpen?.(row.original);
  }

  function toggleRow(row: Row<typeof features, T>, checked: boolean, shift = false) {
    const anchor = anchorRef.current;
    anchorRef.current = row.id;
    if (shift && anchor !== null && anchor !== row.id) {
      const ids = displayed.map((candidate) => candidate.id);
      const from = ids.indexOf(anchor);
      const to = ids.indexOf(row.id);
      if (from !== -1 && to !== -1) {
        const [start = 0, end = 0] = from < to ? [from, to] : [to, from];
        table.setRowSelection((current) => {
          const next = { ...current };
          for (const id of ids.slice(start, end + 1)) {
            if (checked) next[id] = true;
            else delete next[id];
          }
          return next;
        });
        return;
      }
    }
    row.toggleSelected(checked);
  }

  function moveFocus(from: HTMLElement, target: 'next' | 'previous' | 'first' | 'last') {
    const list = [...(tableRef.current?.querySelectorAll<HTMLElement>('tr[data-row-id]') ?? [])];
    const index = list.indexOf(from);
    const next =
      target === 'first'
        ? list[0]
        : target === 'last'
          ? list[list.length - 1]
          : list[index + (target === 'next' ? 1 : -1)];
    next?.focus();
  }

  function onRowKeyDown(event: KeyboardEvent<HTMLTableRowElement>, row: Row<typeof features, T>) {
    if (event.target !== event.currentTarget) return;
    const key = event.key;
    if (key === 'ArrowDown' || (single && key === 'j')) moveFocus(event.currentTarget, 'next');
    else if (key === 'ArrowUp' || (single && key === 'k'))
      moveFocus(event.currentTarget, 'previous');
    else if (key === 'Home') moveFocus(event.currentTarget, 'first');
    else if (key === 'End') moveFocus(event.currentTarget, 'last');
    else if (key === 'Enter') activate(row);
    else if (key === ' ' && multiple) toggleRow(row, !row.getIsSelected());
    else return;
    event.preventDefault();
  }

  function onRowClick(event: MouseEvent<HTMLTableRowElement>, row: Row<typeof features, T>) {
    if (!navigable) return;
    if (event.target instanceof Element && event.target.closest('a, button, input, label')) return;
    activate(row);
  }

  const handlersRef = useRef<RowHandlers<T> | null>(null);
  useLayoutEffect(() => {
    handlersRef.current = {
      focus: (id) => {
        setFocusedId(id);
      },
      keyDown: onRowKeyDown,
      click: onRowClick,
      check: (row, checked, shift) => {
        toggleRow(row, checked, shift);
      },
      toggleTree: (row) => {
        tree?.onToggle(row);
      },
    };
  });
  const handlers = useMemo<RowHandlers<T>>(
    () => ({
      focus: (id) => handlersRef.current?.focus(id),
      keyDown: (event, row) => handlersRef.current?.keyDown(event, row),
      click: (event, row) => handlersRef.current?.click(event, row),
      check: (row, checked, shift) => handlersRef.current?.check(row, checked, shift),
      toggleTree: (row) => handlersRef.current?.toggleTree(row),
    }),
    [],
  );

  function renderRow(row: Row<typeof features, T>, index: number, last: boolean) {
    const extra = rowProps?.(row.original);
    const level = tree?.level(row.original) ?? 0;
    const expanded = tree?.expanded(row.original);
    const next = displayed[index + 1];
    return (
      <BodyRow
        key={row.id}
        row={row}
        columnByKey={columnByKey}
        handlers={handlers}
        mode={selection?.mode}
        rowLabel={selection?.mode === 'multiple' ? selection.rowLabel : undefined}
        selected={row.getIsSelected()}
        current={currentId === row.id}
        tabStop={row.id === tabStopId}
        navigable={navigable}
        last={last}
        treeColumn={tree?.column}
        level={level}
        expanded={expanded}
        controls={expanded && next ? `${uid}-${next.id}` : undefined}
        domId={extra?.id ?? (tree ? `${uid}-${row.id}` : undefined)}
        force={extra?.['data-force']}
        renderActions={rowActions?.render}
        actionsAlways={rowActions?.visible === 'always'}
      />
    );
  }

  const footerCell =
    'border-t-hairline border-b-total border-line-total py-2.5 pe-3 ps-0 text-start align-top font-semibold last:pe-0';
  const headerClass =
    'text-caps border-b-hairline border-line-strong pb-2 pe-3 text-start align-bottom whitespace-nowrap text-hint last:pe-0';

  return (
    <div
      {...rest}
      ref={ref}
      data-density={density}
      aria-busy={busy || undefined}
      className={cn('group/dt flex min-w-0 flex-col', className)}
    >
      {busy ? (
        <SkeletonStatus>{dataTableText('loadingWhat', { what: state.what })}</SkeletonStatus>
      ) : null}
      <div className="relative overflow-x-auto">
        <table
          ref={tableRef}
          aria-label={busy ? dataTableText('loadingWhat', { what: state.what }) : label}
          className="w-full border-separate border-spacing-0 text-body text-default"
        >
          <thead>
            {table.getHeaderGroups().map((headerGroup) => (
              <tr key={headerGroup.id}>
                {multiple ? (
                  <th scope="col" className={cn(headerClass, 'w-8 ps-1')}>
                    <Checkbox
                      aria-label={dataTableText('selectAll')}
                      className="relative -top-0.5"
                      disabled={busy || rows.length === 0}
                      checked={
                        table.getIsAllRowsSelected()
                          ? true
                          : table.getIsSomeRowsSelected()
                            ? 'indeterminate'
                            : false
                      }
                      onCheckedChange={(checked) => {
                        table.toggleAllRowsSelected(checked);
                      }}
                    />
                  </th>
                ) : null}
                {single ? (
                  <th scope="col" className={cn(headerClass, 'w-5')}>
                    <span className="sr-only">{dataTableText('selectionColumn')}</span>
                  </th>
                ) : null}
                {headerGroup.headers.map((header) => {
                  const column = columnByKey.get(header.column.id);
                  if (!column) return null;
                  const direction = header.column.getIsSorted();
                  const title = column.hideHeader ? (
                    <span className="sr-only">{column.header}</span>
                  ) : (
                    <table.FlexRender header={header} />
                  );
                  return (
                    <th
                      key={header.id}
                      scope="col"
                      aria-sort={
                        direction === 'asc'
                          ? 'ascending'
                          : direction === 'desc'
                            ? 'descending'
                            : undefined
                      }
                      data-sorted={direction ? '' : undefined}
                      data-force={column['data-force']}
                      className={cn(
                        headerClass,
                        columnClasses(column),
                        'data-[sorted]:text-default',
                      )}
                    >
                      {header.column.getCanSort() && sort ? (
                        <button
                          type="button"
                          onClick={header.column.getToggleSortingHandler()}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-badge bg-transparent p-0 uppercase hover:text-default in-forced-hover:text-default"
                        >
                          {title}
                          <Icon
                            icon={
                              direction === 'asc'
                                ? ArrowUp
                                : direction === 'desc'
                                  ? ArrowDown
                                  : ChevronsUpDown
                            }
                            size="sm"
                            className={direction ? 'text-default' : 'text-hint'}
                          />
                        </button>
                      ) : (
                        title
                      )}
                    </th>
                  );
                })}
                {rowActions ? (
                  <th scope="col" className={headerClass}>
                    <span className="sr-only">{dataTableText('actionsColumn')}</span>
                  </th>
                ) : null}
              </tr>
            ))}
          </thead>

          {state.kind === 'loading' ? (
            <tbody>
              {Array.from({ length: state.rows ?? 4 }, (_, rowIndex) => (
                <tr key={rowIndex}>
                  {Array.from({ length: columnCount }, (_, cellIndex) => {
                    const column = columns[cellIndex - leadingCells];
                    return (
                      <td
                        key={cellIndex}
                        className={cn(cellBase, rowIndex === (state.rows ?? 4) - 1 && 'border-b-0')}
                      >
                        {cellIndex < leadingCells || !column ? null : (
                          <span className={cn('flex', column.align === 'end' && 'justify-end')}>
                            <Skeleton
                              width={
                                SKELETON_WIDTHS[(rowIndex + cellIndex) % SKELETON_WIDTHS.length] ??
                                '70%'
                              }
                            />
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          ) : null}

          {state.kind === 'empty' || state.kind === 'error' ? (
            <tbody>
              <tr>
                <td colSpan={columnCount} className="px-0 py-8 text-center align-middle text-muted">
                  <span
                    role={state.kind === 'error' ? 'alert' : undefined}
                    className="inline-flex max-w-content-text flex-col items-center gap-2"
                  >
                    <span
                      className={cn(
                        'inline-flex items-center gap-1.5 font-semibold',
                        state.kind === 'error' ? 'text-status-critical' : 'text-default',
                      )}
                    >
                      {state.kind === 'error' ? <Icon icon={CircleAlert} size="sm" /> : null}
                      {state.title}
                    </span>
                    {state.description ? <span>{state.description}</span> : null}
                    {state.kind === 'error' ? (
                      <Button size="sm" onClick={state.onRetry}>
                        {dataTableText('retry')}
                      </Button>
                    ) : (
                      state.action
                    )}
                  </span>
                </td>
              </tr>
            </tbody>
          ) : null}

          {showRows
            ? sections.map((section, sectionIndex) => (
                <tbody key={section.key ?? 'rows'}>
                  {groups && section.key !== null ? (
                    <tr>
                      <th
                        scope="rowgroup"
                        colSpan={columnCount}
                        className={cn(
                          'border-b-hairline border-line-strong pb-2 text-start font-semibold',
                          sectionIndex === 0 ? 'pt-3' : 'pt-6',
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="text-caps text-hint">
                            {groups.label(
                              section.key,
                              section.rows.map((row) => row.original),
                            )}
                          </span>
                          <span className="text-meta font-regular text-muted">
                            {section.rows.length}
                          </span>
                          {groups.aside ? (
                            <span className="ms-auto inline-flex items-center gap-3 font-semibold">
                              {groups.aside(
                                section.key,
                                section.rows.map((row) => row.original),
                              )}
                            </span>
                          ) : null}
                        </span>
                      </th>
                    </tr>
                  ) : null}
                  {section.rows.map((row, index) => {
                    const offset = displayed.indexOf(row);
                    const lastOfBody = index === section.rows.length - 1;
                    return <Fragment key={row.id}>{renderRow(row, offset, lastOfBody)}</Fragment>;
                  })}
                  {state.kind === 'retry' && sectionIndex === sections.length - 1 ? (
                    <tr>
                      <td
                        colSpan={columnCount}
                        className="border-t-hairline border-status-critical-line px-0 py-2.5"
                      >
                        <span role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <Icon
                            icon={CircleAlert}
                            size="sm"
                            className="flex-none text-status-critical"
                          />
                          <span>{state.message}</span>
                          <Button size="sm" onClick={state.onRetry}>
                            {dataTableText('retry')}
                          </Button>
                        </span>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              ))
            : null}

          {hasFooter && showRows ? (
            <tfoot>
              <tr>
                {Array.from({ length: leadingCells }, (_, index) => (
                  <td key={`lead-${String(index)}`} className={footerCell} />
                ))}
                {columns.map((column) => {
                  const className = cn(footerCell, columnClasses(column));
                  return column.footerRowHeader ? (
                    <th key={column.key} scope="row" className={className}>
                      {column.footer}
                    </th>
                  ) : (
                    <td key={column.key} className={className}>
                      {column.footer}
                    </td>
                  );
                })}
                {rowActions ? <td className={footerCell} /> : null}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>
      {children}
    </div>
  );
}
