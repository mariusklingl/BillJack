import { flexRender, type Row, type RowData } from '@tanstack/react-table';
import { ArrowRight, ChevronRight } from 'lucide-react';
import { memo, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { cn } from '../../lib/cn.ts';
import { Checkbox } from '../../primitives/Checkbox/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { dataTableText } from './DataTable.messages.ts';
import type { Features } from './features.ts';
import type { DataTableColumn } from './types.ts';

export const cellBase =
  'border-b-hairline border-line py-3 pe-3 ps-0 text-start align-top last:pe-0';

export function columnClasses<T>(column: DataTableColumn<T>): string {
  return cn(
    column.align === 'end' && 'text-end whitespace-nowrap',
    column.nowrap && 'whitespace-nowrap',
    column.wrap === 'anywhere' && 'wrap-anywhere',
    column.wrap === 'hyphenate' && 'wrap-anywhere hyphens-auto',
  );
}

/** Handlers the table hands to every row. They keep their identity so unchanged rows can skip rendering. */
export type RowHandlers<T extends RowData> = {
  focus: (id: string) => void;
  keyDown: (event: KeyboardEvent<HTMLTableRowElement>, row: Row<Features, T>) => void;
  click: (event: MouseEvent<HTMLTableRowElement>, row: Row<Features, T>) => void;
  check: (row: Row<Features, T>, checked: boolean, shift: boolean) => void;
  toggleTree: (row: T) => void;
};

export type BodyRowProps<T extends RowData> = {
  row: Row<Features, T>;
  columnByKey: ReadonlyMap<string, DataTableColumn<T>>;
  handlers: RowHandlers<T>;
  mode: 'multiple' | 'single' | undefined;
  rowLabel: ((row: T) => string) | undefined;
  selected: boolean;
  current: boolean;
  tabStop: boolean;
  navigable: boolean;
  last: boolean;
  treeColumn: string | undefined;
  level: 0 | 1 | 2;
  /** `undefined`: no children. */
  expanded: boolean | undefined;
  /** The DOM id of the first child row (`aria-controls`). */
  controls: string | undefined;
  domId: string | undefined;
  force: string | undefined;
  renderActions: ((row: T) => ReactNode) | undefined;
  actionsAlways: boolean;
};

function TreeCell<T extends RowData>({
  row,
  content,
  level,
  expanded,
  controls,
  onToggle,
}: {
  row: T;
  content: ReactNode;
  level: 0 | 1 | 2;
  expanded: boolean | undefined;
  controls: string | undefined;
  onToggle: (row: T) => void;
}) {
  if (level === 2) return content;
  if (expanded === undefined) return <span className="inline-flex ps-5">{content}</span>;
  return (
    <button
      type="button"
      aria-expanded={expanded}
      aria-controls={controls}
      onClick={() => {
        onToggle(row);
      }}
      onKeyDown={(event) => {
        if ((event.key === 'ArrowRight' && !expanded) || (event.key === 'ArrowLeft' && expanded)) {
          event.preventDefault();
          onToggle(row);
        }
      }}
      className="group/toggle inline-flex max-w-full cursor-pointer items-start gap-1.5 rounded-badge bg-transparent p-0 text-start"
    >
      <Icon
        icon={ChevronRight}
        size="sm"
        // THEME-GAP: the design centres the chevron on the 20 px line with 3 px; the scale has 2 px.
        className={cn(
          'mt-0.5 text-muted transition-transform duration-hover ease-move',
          'group-hover/toggle:text-default motion-reduce:transition-none',
          expanded && 'rotate-90',
        )}
      />
      {content}
    </button>
  );
}

function BodyRowView<T extends RowData>({
  row,
  columnByKey,
  handlers,
  mode,
  rowLabel,
  selected,
  current,
  tabStop,
  navigable,
  last,
  treeColumn,
  level,
  expanded,
  controls,
  domId,
  force,
  renderActions,
  actionsAlways,
}: BodyRowProps<T>) {
  const cell = cn(cellBase, last && 'border-b-0', 'group-data-[density=compact]/dt:py-1.5');
  return (
    <tr
      id={domId}
      data-force={force}
      data-row-id={row.id}
      tabIndex={navigable ? (tabStop ? 0 : -1) : undefined}
      aria-current={current ? 'true' : undefined}
      aria-selected={mode === 'multiple' && selected ? true : undefined}
      onFocus={
        navigable
          ? () => {
              handlers.focus(row.id);
            }
          : undefined
      }
      onKeyDown={
        navigable || mode === 'multiple'
          ? (event) => {
              handlers.keyDown(event, row);
            }
          : undefined
      }
      onClick={(event) => {
        handlers.click(event, row);
      }}
      className={cn(
        'group/row transition-colors duration-hover ease-move motion-reduce:transition-none',
        navigable && 'cursor-pointer hover:bg-surface-hover focus-visible:-outline-offset-2',
        level === 2 && 'bg-surface-tray',
        (selected || current) && 'bg-surface-selected font-semibold',
        (selected || current) && navigable && 'hover:bg-surface-selected',
      )}
    >
      {mode === 'multiple' ? (
        <td className={cn(cell, 'w-8 ps-1')}>
          <Checkbox
            aria-label={dataTableText('selectRow', { name: rowLabel?.(row.original) ?? row.id })}
            checked={selected}
            onClick={(event) => {
              shiftOfLastClick.current = event.shiftKey;
            }}
            onCheckedChange={(checked) => {
              handlers.check(row, checked, shiftOfLastClick.current);
            }}
          />
        </td>
      ) : null}
      {mode === 'single' ? (
        <td className={cn(cell, 'w-5 ps-1 pe-0.5 text-accent-text')}>
          <Icon
            icon={ArrowRight}
            size="sm"
            className={cn('mt-0.5 align-top', current ? 'visible' : 'invisible')}
          />
        </td>
      ) : null}
      {row.getAllCells().map((candidate) => {
        const column = columnByKey.get(candidate.column.id);
        if (!column) return null;
        const content = flexRender(candidate.column.columnDef.cell, candidate.getContext());
        const isTree = treeColumn === column.key;
        return (
          <td
            key={candidate.id}
            className={cn(
              cell,
              columnClasses(column),
              isTree && level === 1 && 'ps-6',
              isTree && level === 2 && 'ps-12',
            )}
          >
            {isTree ? (
              <TreeCell
                row={row.original}
                content={content}
                level={level}
                expanded={expanded}
                controls={controls}
                onToggle={handlers.toggleTree}
              />
            ) : (
              content
            )}
          </td>
        );
      })}
      {renderActions ? (
        <td
          className={cn(
            cell,
            'w-px py-1.5 text-end whitespace-nowrap group-data-[density=compact]/dt:py-0',
          )}
        >
          <span
            className={cn(
              'inline-flex gap-1 transition-opacity duration-hover ease-move motion-reduce:transition-none',
              actionsAlways || selected || current
                ? 'opacity-100'
                : 'opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100 group-data-[force=hover]/row:opacity-100',
            )}
          >
            {renderActions(row.original)}
          </span>
        </td>
      ) : null}
    </tr>
  );
}

/** Whether the click that toggled a checkbox had Shift held (the `change` event has no such info). */
const shiftOfLastClick = { current: false };

/**
 * One body row. Memoised: a selection change re-renders the rows whose own flags changed, not all
 * of them — as long as the caller keeps `columns`, `data`, `rowLabel` and `rowActions.render` stable.
 */
// The cast keeps the generic signature through `memo`.
export const BodyRow = memo(BodyRowView) as typeof BodyRowView;
