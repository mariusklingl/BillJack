import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { LineItemTable, type LineItem, type LineItemTableProps } from './index.ts';

const ITEMS: readonly LineItem[] = [
  {
    id: 'a',
    name: 'Webdesign',
    description: 'Startseite',
    quantity: '8',
    unit: 'Stunden',
    unitPriceCents: 9000,
    amountCents: 72000,
  },
  {
    id: 'b',
    name: 'Hosting',
    description: '',
    quantity: '12',
    unit: 'Monat',
    unitPriceCents: 1500,
    amountCents: 18000,
  },
];
const TOTAL = { label: 'Gesamtbetrag', cents: 90000 };

function Harness(props: Partial<LineItemTableProps> & { initial?: readonly LineItem[] }) {
  const { initial = ITEMS, onChange, ...rest } = props;
  const [items, setItems] = useState(initial);
  return (
    <LineItemTable
      items={items}
      total={TOTAL}
      onChange={(next) => {
        setItems(next);
        onChange?.(next);
      }}
      {...rest}
    />
  );
}

describe('LineItemTable', () => {
  it('shows positions with a labelled field per cell and the amounts it was given', () => {
    render(<Harness />);
    expect(screen.getByRole('table', { name: 'Positionen' })).toBeInTheDocument();
    expect(screen.getByLabelText('Position 1 Leistung')).toHaveValue('Webdesign');
    expect(screen.getByLabelText('Position 2 Menge')).toHaveValue('12');
    expect(screen.getByText(/720,00/)).toBeInTheDocument();
    expect(screen.getByText(/900,00/)).toBeInTheDocument();
  });

  it('does not calculate: changing the quantity leaves the amount alone', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.clear(screen.getByLabelText('Position 1 Menge'));
    await user.type(screen.getByLabelText('Position 1 Menge'), '10');
    expect(screen.getByText(/720,00/)).toBeInTheDocument();
  });

  it('reports every edit with the whole new list', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onChange={onChange} />);
    await user.type(screen.getByLabelText('Position 2 Leistung'), 'x');
    expect(onChange).toHaveBeenLastCalledWith([ITEMS[0], { ...ITEMS[1], name: 'Hostingx' }]);
  });

  it('marks a cell with an error and links the message', () => {
    render(
      <Harness
        initial={[
          { ...ITEMS[0]!, quantity: '', error: { field: 'quantity', message: 'Menge fehlt' } },
        ]}
      />,
    );
    const field = screen.getByLabelText('Position 1 Menge');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('Menge fehlt');
  });

  it('moves a position with the handle arrows and announces it', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole('button', { name: 'Position 1 verschieben' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByLabelText('Position 1 Leistung')).toHaveValue('Hosting');
    expect(screen.getByRole('status')).toHaveTextContent('Position 2 von 2 verschoben');
  });

  it('moves with Alt+Arrow in a field and adds with Shift+Enter', async () => {
    const onAdd = vi.fn();
    const user = userEvent.setup();
    render(<Harness onAdd={onAdd} />);
    await user.click(screen.getByLabelText('Position 2 Leistung'));
    await user.keyboard('{Alt>}{ArrowUp}{/Alt}');
    expect(screen.getByLabelText('Position 1 Leistung')).toHaveValue('Hosting');
    await waitFor(() => {
      expect(screen.getByLabelText('Position 1 Leistung')).toHaveFocus();
    });
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('duplicates and removes through the row menu', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: 'Position 1: Aktionen' }));
    await user.click(await screen.findByRole('menuitem', { name: /Duplizieren/ }));
    expect(screen.getAllByLabelText(/Position \d Leistung/)).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Position 3: Aktionen' }));
    await user.click(await screen.findByRole('menuitem', { name: /Entfernen/ }));
    expect(screen.getAllByLabelText(/Position \d Leistung/)).toHaveLength(2);
  });

  it('shows the totals it is given, the sub total only when passed', () => {
    const { rerender } = render(<LineItemTable items={ITEMS} total={TOTAL} />);
    expect(screen.queryByText('Zwischensumme')).not.toBeInTheDocument();
    expect(screen.getByText('Gesamtbetrag')).toBeInTheDocument();
    rerender(
      <LineItemTable
        items={ITEMS}
        total={TOTAL}
        totals={[{ label: 'Zwischensumme', cents: 100000 }]}
      />,
    );
    expect(screen.getByText('Zwischensumme')).toBeInTheDocument();
  });

  it('in read-only mode shows text, no fields, no handle, no menu', () => {
    render(<LineItemTable items={ITEMS} total={TOTAL} readOnly />);
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Webdesign')).toBeInTheDocument();
    expect(screen.getByText('Startseite')).toBeInTheDocument();
  });

  it('has the receipt columns: category, description, amount typed in', async () => {
    const user = userEvent.setup();
    render(<Harness columns="receipt" />);
    expect(screen.queryByRole('columnheader', { name: 'Menge' })).not.toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Kategorie' })).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Position 1 Betrag'));
    await user.type(screen.getByLabelText('Position 1 Betrag'), '5');
    expect(screen.getByLabelText('Position 1 Betrag')).toHaveValue('5');
  });

  it('stacks by itself in a narrow column, and keeps the table when told so', async () => {
    const observers: ((width: number) => void)[] = [];
    class Observer {
      readonly notify: (width: number) => void;
      constructor(callback: ResizeObserverCallback) {
        this.notify = (width) => {
          callback([{ contentRect: { width } } as ResizeObserverEntry], this);
        };
      }
      observe(): void {
        observers.push(this.notify);
      }
      unobserve(): void {}
      disconnect(): void {}
    }
    const original = globalThis.ResizeObserver;
    vi.stubGlobal('ResizeObserver', Observer);
    try {
      const { unmount } = render(<Harness />);
      expect(screen.getByRole('table')).toBeInTheDocument();
      act(() => {
        for (const notify of observers) notify(560);
      });
      await waitFor(() => {
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
      });
      expect(screen.getByRole('textbox', { name: 'Position 1 Leistung' })).toHaveValue('Webdesign');
      act(() => {
        for (const notify of observers) notify(720);
      });
      await waitFor(() => {
        expect(screen.getByRole('table')).toBeInTheDocument();
      });
      unmount();

      observers.length = 0;
      render(<Harness stacked={false} />);
      expect(observers).toHaveLength(0);
      expect(screen.getByRole('table')).toBeInTheDocument();
    } finally {
      vi.stubGlobal('ResizeObserver', original);
    }
  });

  it('renders every position as a block when stacked', () => {
    render(<Harness stacked />);
    const list = screen.getByRole('list', { name: 'Positionen' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Position 1 Preis')).toBeInTheDocument();
  });

  it('offers the add actions below the table and passes className and ref', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <LineItemTable
        ref={ref}
        className="extra"
        items={[]}
        total={{ label: 'Gesamtbetrag', cents: 0 }}
        onAdd={() => undefined}
        onPickProduct={() => undefined}
      />,
    );
    expect(screen.getByRole('button', { name: 'Position hinzufügen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aus Produkten wählen' })).toBeInTheDocument();
    expect(screen.getByText('Noch keine Position.')).toBeInTheDocument();
    expect(ref.current).toHaveClass('extra');
  });
});
