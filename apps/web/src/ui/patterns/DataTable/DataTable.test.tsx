import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../../primitives/Button/index.ts';
import { DataTable } from './DataTable.tsx';
import { DataTableLead, DataTableSub } from './DataTableCells.tsx';
import {
  DataTableHiddenNote,
  DataTableNote,
  DataTablePagination,
  DataTableStack,
  pageItems,
} from './DataTableParts.tsx';
import type { DataTableColumn, DataTableSelection, DataTableSort } from './types.ts';

type Invoice = { id: string; number: string; customer: string; due: string; openCents: number };

const INVOICES: readonly Invoice[] = [
  {
    id: 'a',
    number: 'RE-2046',
    customer: 'Praxis Dr. Albers',
    due: '02.06.2027',
    openCents: 12000,
  },
  { id: 'b', number: 'RE-2047', customer: 'Bäckerei Sonnenkorn', due: '05.06.2027', openCents: 9 },
  {
    id: 'c',
    number: 'RE-2044',
    customer: 'Bäckerei Sonnenkorn',
    due: '21.06.2027',
    openCents: 3999,
  },
  {
    id: 'd',
    number: 'RE-2045',
    customer: 'Tischlerei Holzwerk GmbH',
    due: '30.06.2027',
    openCents: 207000,
  },
];

const COLUMNS: readonly DataTableColumn<Invoice>[] = [
  {
    key: 'number',
    header: 'Nr.',
    cell: (row) => <DataTableLead primary>{row.number}</DataTableLead>,
    nowrap: true,
    footer: 'Summe',
    footerRowHeader: true,
    stack: 'lead',
  },
  {
    key: 'customer',
    header: 'Kunde',
    cell: (row) => (
      <>
        {row.customer}
        <DataTableSub>Hosting</DataTableSub>
      </>
    ),
    stack: 'meta',
  },
  {
    key: 'due',
    header: 'Fällig',
    cell: (row) => row.due,
    sortable: true,
    nowrap: true,
    stack: 'meta',
  },
  {
    key: 'open',
    header: 'Offen',
    cell: (row) => String(row.openCents),
    align: 'end',
    sortable: true,
    footer: '2.230,08 €',
    stack: 'amount',
  },
];

const getRowId = (row: Invoice) => row.id;

function Controlled({
  onSelect,
  initial = [],
  mode = 'multiple',
}: {
  onSelect?: (ids: string[]) => void;
  initial?: string[];
  mode?: 'multiple' | 'single';
}) {
  const [ids, setIds] = useState<string[]>(initial);
  const selection: DataTableSelection<Invoice> =
    mode === 'multiple'
      ? {
          mode,
          selectedIds: ids,
          rowLabel: (row) => row.number,
          onChange: (next) => {
            setIds(next);
            onSelect?.(next);
          },
        }
      : {
          mode,
          selectedIds: ids,
          onChange: (next) => {
            setIds(next);
            onSelect?.(next);
          },
        };
  return (
    <DataTable
      label="Rechnungen"
      columns={COLUMNS}
      data={INVOICES}
      getRowId={getRowId}
      selection={selection}
      onRowOpen={() => undefined}
    />
  );
}

describe('DataTable', () => {
  it('is a real table with column headers, row cells and a name', () => {
    render(<DataTable label="Rechnungen" columns={COLUMNS} data={INVOICES} getRowId={getRowId} />);
    const table = screen.getByRole('table', { name: 'Rechnungen' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['Nr.', 'Kunde', 'Fällig', 'Offen']);
    expect(within(table).getAllByRole('row')).toHaveLength(1 + INVOICES.length + 1);
    expect(screen.getByRole('cell', { name: 'RE-2046' })).toBeInTheDocument();
  });

  it('shows a summary row under the body with a row header', () => {
    render(<DataTable label="Rechnungen" columns={COLUMNS} data={INVOICES} getRowId={getRowId} />);
    const summary = screen.getByRole('rowheader', { name: 'Summe' });
    expect(summary.closest('tfoot')).not.toBeNull();
    expect(
      within(summary.closest('tr') as HTMLElement).getByText('2.230,08 €'),
    ).toBeInTheDocument();
  });

  it('passes ref, className and native attributes to the frame', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <DataTable
        ref={ref}
        className="extra"
        data-x="1"
        label="Rechnungen"
        columns={COLUMNS}
        data={INVOICES}
        getRowId={getRowId}
      />,
    );
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });

  describe('sorting (controlled)', () => {
    function Sorted({ onChange }: { onChange: DataTableSort['onChange'] }) {
      const [direction, setDirection] = useState<'asc' | 'desc'>('asc');
      return (
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={INVOICES}
          getRowId={getRowId}
          sort={{
            key: 'due',
            direction,
            onChange: (next) => {
              setDirection(next.direction);
              onChange(next);
            },
          }}
        />
      );
    }

    it('marks the sorted column with aria-sort and reports a change of order as an event', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<Sorted onChange={onChange} />);
      expect(screen.getByRole('columnheader', { name: 'Fällig' })).toHaveAttribute(
        'aria-sort',
        'ascending',
      );
      expect(screen.getByRole('columnheader', { name: 'Nr.' })).not.toHaveAttribute('aria-sort');
      await user.click(screen.getByRole('button', { name: 'Fällig' }));
      expect(onChange).toHaveBeenLastCalledWith({ key: 'due', direction: 'desc' });
      expect(screen.getByRole('columnheader', { name: 'Fällig' })).toHaveAttribute(
        'aria-sort',
        'descending',
      );
    });

    it('starts ascending on another column and works with Enter', async () => {
      const user = userEvent.setup();
      const onChange = vi.fn();
      render(<Sorted onChange={onChange} />);
      screen.getByRole('button', { name: 'Offen' }).focus();
      await user.keyboard('{Enter}');
      expect(onChange).toHaveBeenLastCalledWith({ key: 'open', direction: 'asc' });
    });

    it('has no sort button on columns that are not sortable', () => {
      render(<Sorted onChange={vi.fn()} />);
      expect(screen.queryByRole('button', { name: 'Kunde' })).not.toBeInTheDocument();
    });
  });

  describe('multiple selection', () => {
    it('has a checkbox per row named after the row and one for all', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<Controlled onSelect={onSelect} />);
      await user.click(screen.getByRole('checkbox', { name: 'RE-2047 auswählen' }));
      expect(onSelect).toHaveBeenLastCalledWith(['b']);
      expect(screen.getByRole('checkbox', { name: 'RE-2047 auswählen' })).toBeChecked();
    });

    it('selects all, shows a mixed state for a part and clears again', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<Controlled onSelect={onSelect} />);
      const all = screen.getByRole('checkbox', { name: 'Alle auswählen' });
      await user.click(all);
      expect(onSelect).toHaveBeenLastCalledWith(['a', 'b', 'c', 'd']);
      expect(all).toBeChecked();
      await user.click(screen.getByRole('checkbox', { name: 'RE-2044 auswählen' }));
      expect((all as HTMLInputElement).indeterminate).toBe(true);
      await user.click(all);
      await user.click(all);
      expect(onSelect).toHaveBeenLastCalledWith([]);
    });

    it('extends a range with Shift', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<Controlled onSelect={onSelect} />);
      await user.click(screen.getByRole('checkbox', { name: 'RE-2046 auswählen' }));
      await user.keyboard('{Shift>}');
      await user.click(screen.getByRole('checkbox', { name: 'RE-2044 auswählen' }));
      await user.keyboard('{/Shift}');
      expect(onSelect).toHaveBeenLastCalledWith(['a', 'b', 'c']);
    });

    it('toggles the row under focus with Space', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<Controlled onSelect={onSelect} />);
      const row = screen.getByRole('row', { name: /RE-2046/ });
      row.focus();
      await user.keyboard(' ');
      expect(onSelect).toHaveBeenLastCalledWith(['a']);
    });
  });

  describe('keyboard and single selection', () => {
    it('has one tab stop in the body and moves with the arrow keys, Home and End', async () => {
      const user = userEvent.setup();
      render(<Controlled mode="single" />);
      await user.tab();
      const rows = screen.getAllByRole('row').filter((row) => row.hasAttribute('data-row-id'));
      expect(rows[0]).toHaveFocus();
      await user.keyboard('{ArrowDown}');
      expect(rows[1]).toHaveFocus();
      await user.keyboard('{ArrowDown}{ArrowUp}');
      expect(rows[1]).toHaveFocus();
      await user.keyboard('{End}');
      expect(rows[3]).toHaveFocus();
      await user.keyboard('{Home}');
      expect(rows[0]).toHaveFocus();
      expect(rows.filter((row) => row.tabIndex === 0)).toHaveLength(1);
    });

    it('moves with J and K in a queue and makes the row current with Enter', async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      render(<Controlled mode="single" onSelect={onSelect} />);
      await user.tab();
      await user.keyboard('j');
      await user.keyboard('{Enter}');
      expect(onSelect).toHaveBeenLastCalledWith(['b']);
      const current = screen.getByRole('row', { name: /RE-2047/ });
      expect(current).toHaveAttribute('aria-current', 'true');
      await user.keyboard('k');
      expect(screen.getByRole('row', { name: /RE-2046/ })).toHaveFocus();
    });

    it('opens a row with Enter and with a click, but not from a button inside', async () => {
      const user = userEvent.setup();
      const onRowOpen = vi.fn();
      render(
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={INVOICES}
          getRowId={getRowId}
          onRowOpen={onRowOpen}
          rowActions={{
            render: (row) => <Button size="sm" variant="quiet">{`Erinnern ${row.number}`}</Button>,
          }}
        />,
      );
      await user.tab();
      await user.keyboard('{Enter}');
      expect(onRowOpen).toHaveBeenLastCalledWith(INVOICES[0]);
      await user.click(screen.getByRole('cell', { name: 'RE-2047' }));
      expect(onRowOpen).toHaveBeenLastCalledWith(INVOICES[1]);
      onRowOpen.mockClear();
      await user.click(screen.getByRole('button', { name: 'Erinnern RE-2044' }));
      expect(onRowOpen).not.toHaveBeenCalled();
    });
  });

  describe('row actions', () => {
    it('are reachable with Tab even though they are only shown on hover', async () => {
      const user = userEvent.setup();
      const onRemind = vi.fn();
      render(
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={INVOICES}
          getRowId={getRowId}
          rowActions={{
            render: (row) => (
              <Button
                size="sm"
                variant="quiet"
                onClick={() => {
                  onRemind(row.id);
                }}
              >
                {`Erinnern ${row.number}`}
              </Button>
            ),
          }}
        />,
      );
      await user.tab();
      expect(screen.getByRole('button', { name: 'Erinnern RE-2046' })).toHaveFocus();
      await user.keyboard('{Enter}');
      expect(onRemind).toHaveBeenCalledWith('a');
      expect(screen.getByRole('columnheader', { name: 'Aktionen' })).toBeInTheDocument();
    });
  });

  describe('states', () => {
    it('loading: keeps the head, shows placeholder rows, announces once and is busy', () => {
      const { container } = render(
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={[]}
          getRowId={getRowId}
          state={{ kind: 'loading', what: 'Rechnungen', rows: 3 }}
        />,
      );
      expect(container.firstElementChild).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByRole('status')).toHaveTextContent('Rechnungen werden geladen');
      expect(screen.getAllByRole('columnheader')).toHaveLength(4);
      expect(container.querySelectorAll('tbody tr')).toHaveLength(3);
    });

    it('empty: one cell over all columns with title, sentence and action', () => {
      render(
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={[]}
          getRowId={getRowId}
          state={{
            kind: 'empty',
            title: 'Keine Rechnungen in „Überfällig“',
            description: 'Alles pünktlich bezahlt.',
            action: (
              <Button variant="quiet" size="sm">
                Filter zurücksetzen
              </Button>
            ),
          }}
        />,
      );
      expect(screen.getByText('Keine Rechnungen in „Überfällig“')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Filter zurücksetzen' })).toBeInTheDocument();
      expect(screen.getByRole('cell', { name: /Alles pünktlich/ })).toHaveAttribute('colspan', '4');
    });

    it('error: an alert with a retry button', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      render(
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={[]}
          getRowId={getRowId}
          state={{ kind: 'error', title: 'Rechnungen konnten nicht geladen werden', onRetry }}
        />,
      );
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Rechnungen konnten nicht geladen werden',
      );
      await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('retry: keeps the rows and ends with an alert line and a retry link', async () => {
      const user = userEvent.setup();
      const onRetry = vi.fn();
      render(
        <DataTable
          label="Rechnungen"
          columns={COLUMNS}
          data={INVOICES}
          getRowId={getRowId}
          state={{
            kind: 'retry',
            message: 'Weitere Rechnungen konnten nicht geladen werden.',
            onRetry,
          }}
        />,
      );
      expect(screen.getByRole('cell', { name: 'RE-2046' })).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent('Weitere Rechnungen');
      await user.click(screen.getByRole('button', { name: 'Erneut versuchen' }));
      expect(onRetry).toHaveBeenCalled();
    });
  });

  describe('groups', () => {
    it('make one tbody per group with a row group header, count and aside', () => {
      const { container } = render(
        <DataTable
          label="Zu erledigen"
          columns={COLUMNS}
          data={INVOICES}
          getRowId={getRowId}
          groups={{
            key: (row) => (row.openCents > 5000 ? 'high' : 'low'),
            label: (key) => (key === 'high' ? 'Große Beträge' : 'Kleine Beträge'),
            aside: (key, rows) => <span>{`Summe ${key} ${String(rows.length)}`}</span>,
          }}
        />,
      );
      expect(container.querySelectorAll('tbody')).toHaveLength(2);
      const groups = screen
        .getAllByRole('rowheader')
        .filter((cell) => cell.getAttribute('scope') === 'rowgroup');
      expect(groups.map((cell) => cell.textContent)).toEqual([
        'Große Beträge2Summe high 2',
        'Kleine Beträge2Summe low 2',
      ]);
      expect(groups[0]).toHaveAttribute('colspan', '4');
    });
  });

  describe('tree', () => {
    type Line = { id: string; label: string; level: 0 | 1 | 2; open?: boolean };
    const LINES: readonly Line[] = [
      { id: 'l0', label: 'Betriebsausgaben', level: 0, open: true },
      { id: 'l1', label: 'Software', level: 1, open: false },
      { id: 'l2', label: 'Fortbildung', level: 1 },
      { id: 'l3', label: 'Buchung 13.01.', level: 2 },
    ];
    const lineColumns: readonly DataTableColumn<Line>[] = [
      { key: 'label', header: 'Bezeichnung', cell: (row) => row.label },
    ];
    it('puts a toggle on rows with children (aria-expanded, aria-controls) and none on leaves', async () => {
      const user = userEvent.setup();
      const onToggle = vi.fn();
      render(
        <DataTable
          label="Ausgaben"
          columns={lineColumns}
          data={LINES}
          getRowId={(row) => row.id}
          tree={{
            column: 'label',
            level: (row) => row.level,
            expanded: (row) => row.open,
            onToggle,
          }}
        />,
      );
      const top = screen.getByRole('button', { name: 'Betriebsausgaben' });
      expect(top).toHaveAttribute('aria-expanded', 'true');
      const controlled = document.getElementById(top.getAttribute('aria-controls') ?? '');
      expect(controlled).toHaveTextContent('Software');
      const software = screen.getByRole('button', { name: 'Software' });
      expect(software).toHaveAttribute('aria-expanded', 'false');
      expect(screen.queryByRole('button', { name: 'Fortbildung' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Buchung 13.01.' })).not.toBeInTheDocument();
      software.focus();
      await user.keyboard('{ArrowRight}');
      expect(onToggle).toHaveBeenLastCalledWith(LINES[1]);
      top.focus();
      await user.keyboard('{ArrowLeft}');
      expect(onToggle).toHaveBeenLastCalledWith(LINES[0]);
      await user.keyboard('{ArrowRight}');
      expect(onToggle).toHaveBeenCalledTimes(2);
      await user.keyboard(' ');
      expect(onToggle).toHaveBeenCalledTimes(3);
    });
  });
});

describe('DataTable with many rows', () => {
  it('draws 1 000 rows and selects all of them in one step', async () => {
    const user = userEvent.setup();
    const many: Invoice[] = Array.from({ length: 1000 }, (_, index) => ({
      id: `x${String(index)}`,
      number: `RE-${String(index)}`,
      customer: 'Kunde',
      due: '01.01.2027',
      openCents: index,
    }));
    const onSelect = vi.fn();
    render(
      <DataTable
        label="Viele"
        columns={COLUMNS}
        data={many}
        getRowId={getRowId}
        selection={{
          mode: 'multiple',
          selectedIds: [],
          rowLabel: (row) => row.number,
          onChange: onSelect,
        }}
      />,
    );
    expect(screen.getAllByRole('row')).toHaveLength(1 + 1000 + 1);
    await user.click(screen.getByRole('checkbox', { name: 'Alle auswählen' }));
    expect(onSelect.mock.calls[0]?.[0]).toHaveLength(1000);
  });
});

describe('DataTablePagination', () => {
  it('names range and selection, marks the current page and reports page changes', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    render(
      <DataTablePagination
        page={1}
        pageSize={25}
        total={142}
        what="Rechnungen"
        selectedCount={1}
        onPageChange={onPageChange}
      />,
    );
    expect(screen.getByText('1–25 von 142 Rechnungen · 1 ausgewählt')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Vorige Seite' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Seite 1' })).toHaveAttribute('aria-current', 'page');
    await user.click(screen.getByRole('button', { name: 'Seite 3' }));
    expect(onPageChange).toHaveBeenLastCalledWith(3);
    await user.click(screen.getByRole('button', { name: 'Nächste Seite' }));
    expect(onPageChange).toHaveBeenLastCalledWith(2);
  });

  it('shortens many pages with a gap and disables "next" on the last page', () => {
    expect(pageItems(1, 6)).toEqual([1, 2, 3, 'gap', 6]);
    expect(pageItems(5, 12)).toEqual(
      [1, 2, 3, 'gap', 4, 5, 6, 'gap', 12].filter(
        (x, i, a) => !(x === 'gap' && a[i - 1] === 3 && a[i + 1] === 4),
      ),
    );
    render(
      <DataTablePagination
        page={6}
        pageSize={25}
        total={142}
        what="Rechnungen"
        onPageChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Nächste Seite' })).toBeDisabled();
    expect(screen.getByText('126–142 von 142 Rechnungen')).toBeInTheDocument();
  });
});

describe('DataTableNote', () => {
  it('shows the hidden-done line with a link-like button', async () => {
    const user = userEvent.setup();
    const onShow = vi.fn();
    render(<DataTableHiddenNote count={6} onShow={onShow} />);
    expect(screen.getByText('6 erledigte ausgeblendet ·')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'anzeigen' }));
    expect(onShow).toHaveBeenCalled();
  });

  it('takes any text', () => {
    render(<DataTableNote>Nur sichtbare Zeilen</DataTableNote>);
    expect(screen.getByText('Nur sichtbare Zeilen')).toBeInTheDocument();
  });
});

describe('DataTableStack', () => {
  it('is a list with one link per entry: lead value, amount, meta and foot from columns[].stack', () => {
    render(
      <DataTableStack
        label="Rechnungen"
        columns={COLUMNS}
        data={INVOICES}
        getRowId={getRowId}
        rowHref={(row) => `/rechnungen/${row.id}`}
      />,
    );
    const list = screen.getByRole('list', { name: 'Rechnungen' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('link', { name: 'RE-2046' })).toHaveAttribute('href', '/rechnungen/a');
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('02.06.2027');
  });
});
