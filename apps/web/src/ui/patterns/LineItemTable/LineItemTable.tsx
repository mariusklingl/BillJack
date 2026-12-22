import {
  ArrowDown,
  ArrowUp,
  Copy,
  EllipsisVertical,
  GripVertical,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { cn } from '../../lib/cn.ts';
import { Amount } from '../../primitives/Amount/index.ts';
import { Button, IconButton } from '../../primitives/Button/index.ts';
import { Icon } from '../../primitives/Icon/index.ts';
import { Input } from '../../primitives/Input/index.ts';
import { Menu } from '../../primitives/Menu/index.ts';
import { MoneyInput } from '../../primitives/MoneyInput/index.ts';
import { Select } from '../../primitives/Select/index.ts';
import { lineItemText } from './LineItemTable.messages.ts';
import type { LineItem, LineItemField, LineItemTotal } from './types.ts';

/** Below this width of the block the positions are stacked (unless `stacked` says otherwise). */
const STACK_BELOW_PX = 600;

export type LineItemTableProps = Omit<ComponentProps<'div'>, 'onChange'> & {
  items: readonly LineItem[];
  /** Every edit, move, duplicate and removal returns the whole new list. */
  onChange?: (items: readonly LineItem[]) => void;
  /** `invoice`: Leistung · Menge · Einheit · Preis · Betrag. `receipt`: Kategorie · Beschreibung · Betrag. */
  columns?: 'invoice' | 'receipt';
  /**
   * Every position as a block without column heads – for a narrow form column. Left out, the
   * table decides by its own width: below 600 px the fixed number columns would squeeze the name.
   */
  stacked?: boolean;
  /** Text instead of fields, no handle and no menu (committed, role "read"). */
  readOnly?: boolean;
  /** Units offered in the select. */
  units?: readonly string[];
  /** Sub total and discount, only when present. The sum is calculated by the server. */
  totals?: readonly LineItemTotal[];
  /** The grand total ("Gesamtbetrag"). */
  total: LineItemTotal;
  /** Called to make a new row; the caller adds an empty item. */
  onAdd?: () => void;
  onPickProduct?: () => void;
  /** Adds an item behind the given one (Shift+Enter in a row). Defaults to `onAdd`. */
  onAddAfter?: (id: string) => void;
};

const DEFAULT_UNITS = ['Stunden', 'Tage', 'Stück', 'Monat', 'pauschal'] as const;

function move<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (item === undefined || to < 0 || to >= list.length) return [...list];
  next.splice(to, 0, item);
  return next;
}

/**
 * The editable positions of an invoice, correction, subscription or receipt. Shows the sums it is
 * given and does not calculate: money is cents, the server owns the arithmetic. Moving works with
 * the arrow keys on the handle and with the menu (no drag library).
 */
export function LineItemTable({
  items,
  onChange,
  columns = 'invoice',
  stacked: stackedProp,
  readOnly = false,
  units = DEFAULT_UNITS,
  totals,
  total,
  onAdd,
  onPickProduct,
  onAddAfter,
  className,
  ref,
  ...rest
}: LineItemTableProps) {
  const uid = useId();
  const root = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const node = root.current;
    if (!node || stackedProp !== undefined) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      setNarrow(width > 0 && width < STACK_BELOW_PX);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, [stackedProp]);
  const stacked = stackedProp ?? narrow;
  const [announcement, setAnnouncement] = useState('');
  const invoice = columns === 'invoice';
  const update = (id: string, patch: Partial<LineItem>) => {
    onChange?.(
      items.map((item) => (item.id === id ? { ...item, ...patch, error: undefined } : item)),
    );
  };

  function reorder(index: number, to: number) {
    if (to < 0 || to >= items.length) return;
    onChange?.(move(items, index, to));
    setAnnouncement(lineItemText('moved', { n: String(to + 1), total: String(items.length) }));
    // Moving the DOM node drops the focus: give it back to the field (or handle) that had it.
    const active = document.activeElement;
    requestAnimationFrame(() => {
      if (active instanceof HTMLElement && active.isConnected) active.focus();
      else
        root.current
          ?.querySelector<HTMLElement>(`[data-handle="${items[index]?.id ?? ''}"]`)
          ?.focus();
    });
  }

  function duplicate(index: number) {
    const source = items[index];
    if (!source) return;
    const copy = {
      ...source,
      id: `${source.id}-copy-${String(items.length + 1)}`,
      error: undefined,
    };
    const next = [...items];
    next.splice(index + 1, 0, copy);
    onChange?.(next);
  }

  /** Shift+Enter adds a position behind this one, Alt+↑/↓ moves it: on every field of the row. */
  function rowKeys(index: number, id: string) {
    return {
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.shiftKey && event.key === 'Enter') {
          event.preventDefault();
          if (onAddAfter) onAddAfter(id);
          else onAdd?.();
        } else if (event.altKey && event.key === 'ArrowUp') {
          event.preventDefault();
          reorder(index, index - 1);
        } else if (event.altKey && event.key === 'ArrowDown') {
          event.preventDefault();
          reorder(index, index + 1);
        }
      },
    };
  }

  const label = (index: number, field: LineItemField | 'description', text: string) =>
    lineItemText('fieldOf', { n: String(index + 1), field: text });
  const errorId = (id: string) => `${uid}-${id}-error`;
  const errorOf = (item: LineItem, field: LineItemField) =>
    item.error?.field === field ? item.error : undefined;
  const fieldError = (item: LineItem, field: LineItemField): ReactNode => {
    const error = errorOf(item, field);
    return error ? (
      <p id={errorId(item.id)} className="text-meta m-0 mt-1 text-status-critical">
        {error.message}
      </p>
    ) : null;
  };
  const describedBy = (item: LineItem, field: LineItemField) =>
    errorOf(item, field) ? errorId(item.id) : undefined;

  function nameField(item: LineItem, index: number) {
    const text = invoice ? lineItemText('service') : lineItemText('category');
    if (readOnly) return <span className="min-w-0 wrap-anywhere">{item.name}</span>;
    return (
      <>
        <Input
          size="sm"
          className="w-full"
          value={item.name}
          {...rowKeys(index, item.id)}
          aria-label={label(index, 'name', text)}
          invalid={errorOf(item, 'name') !== undefined}
          aria-describedby={describedBy(item, 'name')}
          onChange={(event) => {
            update(item.id, { name: event.target.value });
          }}
        />
        {fieldError(item, 'name')}
      </>
    );
  }

  function descriptionField(item: LineItem, index: number) {
    if (readOnly) {
      return item.description ? (
        <span className="text-meta block whitespace-pre-line text-muted">{item.description}</span>
      ) : null;
    }
    return (
      <Input
        size="sm"
        className="w-full"
        multiline="auto"
        value={item.description}
        {...rowKeys(index, item.id)}
        aria-label={label(index, 'description', lineItemText('description'))}
        onChange={(event) => {
          update(item.id, { description: event.target.value });
        }}
      />
    );
  }

  function quantityField(item: LineItem, index: number) {
    if (readOnly) return <span className="tabular-nums">{item.quantity}</span>;
    return (
      <>
        <Input
          size="sm"
          className="w-full"
          inputMode="decimal"
          value={item.quantity}
          {...rowKeys(index, item.id)}
          aria-label={label(index, 'quantity', lineItemText('quantity'))}
          invalid={errorOf(item, 'quantity') !== undefined}
          aria-describedby={describedBy(item, 'quantity')}
          onChange={(event) => {
            update(item.id, { quantity: event.target.value });
          }}
        />
        {fieldError(item, 'quantity')}
      </>
    );
  }

  function unitField(item: LineItem, index: number) {
    if (readOnly) return <span>{item.unit}</span>;
    const options = [
      ...new Set([...units, ...(item.unit && !units.includes(item.unit) ? [item.unit] : [])]),
    ];
    return (
      <Select
        size="sm"
        className="w-full"
        value={item.unit}
        options={options.map((value) => ({ value, label: value }))}
        {...rowKeys(index, item.id)}
        aria-label={label(index, 'unit', lineItemText('unit'))}
        onValueChange={(value) => {
          update(item.id, { unit: value });
        }}
      />
    );
  }

  function priceField(item: LineItem, index: number) {
    if (readOnly)
      return item.unitPriceCents === null ? null : <Amount value={item.unitPriceCents} />;
    return (
      <>
        <MoneyInput
          size="sm"
          className="w-full"
          value={item.unitPriceCents}
          {...rowKeys(index, item.id)}
          aria-label={label(index, 'price', lineItemText('price'))}
          invalid={errorOf(item, 'price') !== undefined}
          aria-describedby={describedBy(item, 'price')}
          onValueChange={(cents) => {
            update(item.id, { unitPriceCents: cents });
          }}
        />
        {fieldError(item, 'price')}
      </>
    );
  }

  function amountField(item: LineItem, index: number) {
    // `invoice`: shown, calculated elsewhere. `receipt`: typed in.
    if (readOnly || invoice) {
      return (
        <span className={cn('block pt-1.5 text-end', readOnly && 'pt-0')}>
          {item.amountCents === null ? null : <Amount value={item.amountCents} />}
        </span>
      );
    }
    return (
      <>
        <MoneyInput
          size="sm"
          className="w-full"
          value={item.amountCents}
          {...rowKeys(index, item.id)}
          aria-label={label(index, 'amount', lineItemText('amount'))}
          invalid={errorOf(item, 'amount') !== undefined}
          aria-describedby={describedBy(item, 'amount')}
          onValueChange={(cents) => {
            update(item.id, { amountCents: cents });
          }}
        />
        {fieldError(item, 'amount')}
      </>
    );
  }

  function handle(item: LineItem, index: number) {
    const helpId = `${uid}-help`;
    return (
      <button
        type="button"
        data-handle={item.id}
        aria-label={lineItemText('handle', { n: String(index + 1) })}
        aria-roledescription={lineItemText('sortable')}
        aria-describedby={helpId}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp') {
            event.preventDefault();
            reorder(index, index - 1);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            reorder(index, index + 1);
          }
        }}
        className="flex h-control-sm w-icon cursor-grab items-center justify-center rounded-badge bg-transparent p-0 text-hint hover:text-default"
      >
        <Icon icon={GripVertical} size="sm" />
      </button>
    );
  }

  function menu(item: LineItem, index: number) {
    return (
      <Menu
        trigger={
          <IconButton
            icon={EllipsisVertical}
            label={lineItemText('menu', { n: String(index + 1) })}
            variant="quiet"
            size="sm"
          />
        }
      >
        <Menu.Item
          icon={Copy}
          onSelect={() => {
            duplicate(index);
          }}
        >
          {lineItemText('duplicate')}
        </Menu.Item>
        <Menu.Item
          icon={ArrowUp}
          shortcut="⌥↑"
          disabled={index === 0}
          onSelect={() => {
            reorder(index, index - 1);
          }}
        >
          {lineItemText('moveUp')}
        </Menu.Item>
        <Menu.Item
          icon={ArrowDown}
          shortcut="⌥↓"
          disabled={index === items.length - 1}
          onSelect={() => {
            reorder(index, index + 1);
          }}
        >
          {lineItemText('moveDown')}
        </Menu.Item>
        <Menu.Separator />
        <Menu.Item
          icon={Trash2}
          tone="critical"
          onSelect={() => {
            onChange?.(items.filter((candidate) => candidate.id !== item.id));
          }}
        >
          {lineItemText('remove')}
        </Menu.Item>
      </Menu>
    );
  }

  const head =
    'text-caps pe-2 pb-2 text-start whitespace-nowrap text-muted border-b-hairline border-line-strong last:pe-0';
  const cell = 'align-top pe-2 pt-2 last:pe-0';
  const rule = 'border-b-hairline border-line';

  return (
    <div
      {...rest}
      ref={(node) => {
        root.current = node;
        if (typeof ref === 'function') ref(node);
        else if (ref) ref.current = node;
      }}
      className={cn('flex min-w-0 flex-col gap-2', className)}
    >
      <span id={`${uid}-help`} className="sr-only">
        {lineItemText('handleHelp')}
      </span>
      <span role="status" className="sr-only">
        {announcement}
      </span>
      {stacked ? (
        <ul aria-label={lineItemText('label')} className="m-0 flex list-none flex-col p-0">
          {items.map((item, index) => (
            <li key={item.id} className={cn('grid grid-cols-4 gap-2 py-3', rule)}>
              <div className="col-span-4 flex items-start gap-2">
                {readOnly ? null : handle(item, index)}
                <div className="min-w-0 flex-1">{nameField(item, index)}</div>
                {readOnly ? null : menu(item, index)}
              </div>
              {invoice ? (
                <>
                  <Labelled text={lineItemText('quantity')}>{quantityField(item, index)}</Labelled>
                  <Labelled text={lineItemText('unit')}>{unitField(item, index)}</Labelled>
                  <Labelled text={lineItemText('price')}>{priceField(item, index)}</Labelled>
                </>
              ) : null}
              <div className={cn('self-end', invoice ? 'col-span-1' : 'col-span-4')}>
                {amountField(item, index)}
              </div>
              <div className="col-span-4">{descriptionField(item, index)}</div>
            </li>
          ))}
        </ul>
      ) : (
        <div className="relative min-w-0 overflow-x-auto">
          <table
            aria-label={lineItemText('label')}
            className="text-body w-full table-fixed border-collapse"
          >
            {/* THEME-GAP: the unit column is 96 px in the design; the select needs more for "Stunden" to fit, so the 128 px step `col-price` is used. */}
            <thead>
              <tr>
                {readOnly ? null : (
                  <th scope="col" className={cn(head, 'w-6')}>
                    <span className="sr-only">{lineItemText('handleHelp')}</span>
                  </th>
                )}
                <th scope="col" className={head}>
                  {invoice ? lineItemText('service') : lineItemText('category')}
                </th>
                {invoice ? (
                  <>
                    <th scope="col" className={cn(head, 'w-col-qty text-end')}>
                      {lineItemText('quantity')}
                    </th>
                    <th scope="col" className={cn(head, 'w-col-price')}>
                      {lineItemText('unit')}
                    </th>
                    <th scope="col" className={cn(head, 'w-col-price text-end')}>
                      {lineItemText('price')}
                    </th>
                  </>
                ) : null}
                <th scope="col" className={cn(head, 'w-col-amount text-end')}>
                  {lineItemText('amount')}
                </th>
                {readOnly ? null : (
                  <th scope="col" className={cn(head, 'w-10')}>
                    <span className="sr-only">{lineItemText('actions')}</span>
                  </th>
                )}
              </tr>
            </thead>
            {items.map((item, index) => (
              <tbody key={item.id}>
                <tr>
                  {readOnly ? null : (
                    <td rowSpan={2} className={cn(cell, rule, 'pb-2')}>
                      {handle(item, index)}
                    </td>
                  )}
                  <td className={cn(cell, readOnly && 'pb-0')}>{nameField(item, index)}</td>
                  {invoice ? (
                    <>
                      <td className={cn(cell, readOnly && 'text-end')}>
                        {quantityField(item, index)}
                      </td>
                      <td className={cell}>{unitField(item, index)}</td>
                      <td className={cn(cell, readOnly && 'text-end')}>
                        {priceField(item, index)}
                      </td>
                    </>
                  ) : null}
                  <td rowSpan={2} className={cn(cell, rule, 'pb-2 text-end')}>
                    {amountField(item, index)}
                  </td>
                  {readOnly ? null : (
                    <td rowSpan={2} className={cn(cell, rule, 'pb-2')}>
                      <div className="flex justify-end">{menu(item, index)}</div>
                    </td>
                  )}
                </tr>
                <tr>
                  <td colSpan={invoice ? 4 : 1} className={cn(cell, rule, 'pt-1 pb-2')}>
                    {descriptionField(item, index)}
                  </td>
                </tr>
              </tbody>
            ))}
          </table>
        </div>
      )}
      {items.length === 0 ? (
        <p className="text-body m-0 text-muted">{lineItemText('empty')}</p>
      ) : null}
      {readOnly ? null : (
        <div className="flex flex-wrap gap-1">
          {onAdd ? (
            <Button variant="quiet" size="sm" icon={Plus} onClick={onAdd}>
              Position hinzufügen
            </Button>
          ) : null}
          {onPickProduct ? (
            <Button variant="quiet" size="sm" onClick={onPickProduct}>
              Aus Produkten wählen
            </Button>
          ) : null}
        </div>
      )}
      {/* THEME-GAP: the totals block is 2 × price + amount (376 px) wide; the scale has 400 px (`dialog-sm`). */}
      <dl
        className={cn(
          'text-body m-0 flex w-full max-w-full w-dialog-sm flex-col gap-1 self-end',
          readOnly || stacked ? '' : 'pe-12',
        )}
      >
        {totals?.map((line) => (
          <TotalLine key={line.label} line={line} />
        ))}
        <TotalLine line={total} grand />
      </dl>
    </div>
  );
}

function Labelled({ text, children }: { text: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <span className="text-caps mb-0.5 block text-muted">{text}</span>
      {children}
    </div>
  );
}

function TotalLine({ line, grand = false }: { line: LineItemTotal; grand?: boolean }) {
  return (
    <div
      className={cn(
        'flex justify-between',
        grand && 'mt-1 border-t-hairline border-line-strong py-2 font-semibold border-b-total',
      )}
    >
      <dt className={cn('text-muted', grand && 'text-default')}>{line.label}</dt>
      <dd className="m-0 ps-4 text-end">
        <Amount value={line.cents} weight={grand ? 'total' : 'regular'} />
      </dd>
    </div>
  );
}
