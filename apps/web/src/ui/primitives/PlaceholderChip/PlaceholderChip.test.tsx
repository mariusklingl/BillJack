import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../Button/index.ts';
import { PlaceholderChip } from './PlaceholderChip.tsx';
import { filterPlaceholders, PlaceholderList, type PlaceholderGroup } from './PlaceholderList.tsx';
import { PlaceholderPicker } from './PlaceholderPicker.tsx';

const GROUPS: readonly PlaceholderGroup[] = [
  {
    label: 'Kunde',
    items: [
      { token: 'kunde.name', label: 'Kunde', description: 'Name des Kunden' },
      {
        token: 'kunde.anrede',
        label: 'Anrede',
        description: 'Begrüßung, z. B. „Guten Tag Herr Lenz“',
      },
    ],
  },
  {
    label: 'Rechnung',
    items: [
      { token: 'rechnung.nummer', label: 'Rechnungsnummer', description: 'z. B. RE-2044' },
      { token: 'rechnung.faellig_am', label: 'Fällig am', description: 'z. B. 28.06.2027' },
    ],
  },
];

describe('PlaceholderChip', () => {
  it('is read as "Platzhalter Fällig am" and keeps the key in data-token; the braces are silent', () => {
    render(<PlaceholderChip token="rechnung.faellig_am" label="Fällig am" />);
    const chip = screen.getByRole('img', { name: 'Platzhalter Fällig am' });
    expect(chip).toHaveAttribute('data-token', 'rechnung.faellig_am');
    expect(chip).toHaveAttribute('contenteditable', 'false');
    expect(chip.textContent).toBe('{{Fällig am}}');
    expect(chip.querySelectorAll('[aria-hidden="true"]')).toHaveLength(3);
  });

  it('shows the key when there is no label', () => {
    render(<PlaceholderChip token="kunde.name" />);
    expect(screen.getByRole('img', { name: 'Platzhalter kunde.name' })).toBeInTheDocument();
  });

  it('unresolved: warning colour, icon and the word, announced as unknown', () => {
    render(<PlaceholderChip token="kunde.geburtstag" state="unresolved" />);
    const chip = screen.getByRole('img', { name: 'Platzhalter kunde.geburtstag, unbekannt' });
    expect(chip).toHaveClass('border-status-warning', 'text-status-warning');
    expect(chip.querySelector('svg')).toBeInTheDocument();
    expect(chip).toHaveTextContent('unbekannt');
  });

  it('marks a selected chip', () => {
    render(<PlaceholderChip token="kunde.name" label="Kunde" selected />);
    const chip = screen.getByRole('img', { name: 'Platzhalter Kunde' });
    expect(chip).toHaveAttribute('data-selected');
    expect(chip).toHaveClass('border-accent', 'bg-surface-selected');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<PlaceholderChip ref={ref} token="a.b" className="ml-2" data-x="1" />);
    const chip = screen.getByRole('img');
    expect(ref.current).toBe(chip);
    expect(chip).toHaveClass('ml-2');
    expect(chip).toHaveAttribute('data-x', '1');
  });
});

describe('filterPlaceholders', () => {
  it('searches label, description and key, ignoring case and umlauts, and drops empty groups', () => {
    expect(filterPlaceholders(GROUPS, 'faell').map((g) => g.items.map((i) => i.token))).toEqual([
      ['rechnung.faellig_am'],
    ]);
    expect(filterPlaceholders(GROUPS, 'herr lenz')[0]?.items[0]?.token).toBe('kunde.anrede');
    expect(filterPlaceholders(GROUPS, 're-20')[0]?.label).toBe('Rechnung');
    expect(filterPlaceholders(GROUPS, '')).toHaveLength(2);
    expect(filterPlaceholders(GROUPS, 'zzz')).toEqual([]);
  });
});

describe('PlaceholderList', () => {
  it('is a listbox with groups; each option holds the chip and its meaning', () => {
    render(<PlaceholderList groups={GROUPS} activeToken="kunde.name" onSelect={() => {}} />);
    const list = screen.getByRole('listbox', { name: 'Platzhalter' });
    expect(within(list).getAllByRole('group')).toHaveLength(2);
    const options = within(list).getAllByRole('option');
    expect(options).toHaveLength(4);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    expect(options[1]).toHaveAttribute('aria-selected', 'false');
    expect(options[3]).toHaveTextContent('z. B. 28.06.2027');
  });

  it('selects on click and filters by query', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const { rerender } = render(<PlaceholderList groups={GROUPS} onSelect={onSelect} />);
    await user.click(screen.getByRole('option', { name: /Fällig am/ }));
    expect(onSelect).toHaveBeenCalledWith('rechnung.faellig_am');
    rerender(<PlaceholderList groups={GROUPS} query="anrede" onSelect={onSelect} />);
    expect(screen.getAllByRole('option')).toHaveLength(1);
    rerender(<PlaceholderList groups={GROUPS} query="zzz" onSelect={onSelect} />);
    expect(screen.queryByRole('option')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Kein Platzhalter gefunden.');
  });

  it('passes className and attributes to its root', () => {
    render(
      <PlaceholderList groups={GROUPS} onSelect={() => {}} className="mt-2" data-testid="l" />,
    );
    expect(screen.getByTestId('l')).toHaveClass('mt-2');
  });
});

describe('PlaceholderPicker', () => {
  function Picker({ onSelect }: { onSelect: (token: string) => void }) {
    return (
      <PlaceholderPicker groups={GROUPS} onSelect={onSelect}>
        <Button>Platzhalter einfügen</Button>
      </PlaceholderPicker>
    );
  }

  it('opens from the trigger with the search field focused and the first item active', async () => {
    const user = userEvent.setup();
    render(<Picker onSelect={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Platzhalter einfügen' }));
    const search = await screen.findByRole('combobox', { name: 'Platzhalter suchen' });
    expect(search).toHaveFocus();
    expect(search.getAttribute('aria-activedescendant')).toBe(
      screen.getAllByRole('option')[0]?.getAttribute('id'),
    );
  });

  it('keyboard: type to filter, ↓ moves, ↵ inserts and closes', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Picker onSelect={onSelect} />);
    await user.click(screen.getByRole('button', { name: 'Platzhalter einfügen' }));
    await screen.findByRole('combobox');
    await user.keyboard('rechnung');
    expect(screen.getAllByRole('option')).toHaveLength(2);
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onSelect).toHaveBeenCalledWith('rechnung.faellig_am');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('Esc closes without inserting; ArrowUp wraps to the last item', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<Picker onSelect={onSelect} />);
    const trigger = screen.getByRole('button', { name: 'Platzhalter einfügen' });
    await user.click(trigger);
    const search = await screen.findByRole('combobox');
    await user.keyboard('{ArrowUp}');
    expect(search.getAttribute('aria-activedescendant')).toBe(
      screen.getAllByRole('option')[3]?.getAttribute('id'),
    );
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
    expect(trigger).toHaveFocus();
  });

  it('can be controlled', async () => {
    const onOpenChange = vi.fn();
    render(
      <PlaceholderPicker groups={GROUPS} onSelect={() => {}} open onOpenChange={onOpenChange}>
        <Button>Platzhalter einfügen</Button>
      </PlaceholderPicker>,
    );
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await userEvent.setup().keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
