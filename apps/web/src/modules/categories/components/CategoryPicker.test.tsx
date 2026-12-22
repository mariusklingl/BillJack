import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { apiFailure, renderWithCategories, sampleCategories } from '../categories-test-kit.tsx';
import { CategoryPicker } from './CategoryPicker.tsx';

function Harness({
  onPick,
  direction,
}: {
  onPick?: (id: string) => void;
  direction?: 'expense' | 'income';
}) {
  const [value, setValue] = useState<string | null>(null);
  return (
    <CategoryPicker
      aria-label="Kategorie"
      value={value}
      direction={direction}
      onValueChange={(id) => {
        setValue(id);
        onPick?.(id);
      }}
    />
  );
}

const open = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await screen.findByRole('button', { name: 'Kategorie' }));
  return screen.findByRole('combobox', { name: 'Kategorie suchen' });
};

describe('CategoryPicker', () => {
  it('shows name, explanation and the EÜR line of every entry, grouped', async () => {
    const user = userEvent.setup();
    renderWithCategories(<Harness />);
    await open(user);
    const software = await screen.findByRole('option', { name: /Software, Abos & Lizenzen/ });
    expect(within(software).getByText('Zeile 50 · Kz 228')).toBeInTheDocument();
    expect(within(software).getByText(/Laufende Software-Abos/)).toBeInTheDocument();
    expect(screen.getByText('IT und Kommunikation')).toBeInTheDocument();
    expect(screen.getByText('Einnahmen')).toBeInTheDocument();
  });

  it('can be used with the keyboard only: open, type, move, choose', async () => {
    const user = userEvent.setup();
    const picked = vi.fn();
    renderWithCategories(<Harness onPick={picked} />);
    await screen.findByRole('button', { name: 'Kategorie' });
    await user.tab();
    expect(screen.getByRole('button', { name: 'Kategorie' })).toHaveFocus();
    await user.keyboard('{Enter}');
    const search = await screen.findByRole('combobox', { name: 'Kategorie suchen' });
    expect(search).toHaveFocus();
    await user.keyboard('abo');
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'Kategorie' })).toHaveFocus();
    await user.keyboard('{Enter}');
    await screen.findByRole('combobox', { name: 'Kategorie suchen' });
    await user.keyboard('{ArrowDown}{ArrowDown}');
    const options = screen.getAllByRole('option');
    expect(screen.getByRole('combobox')).toHaveAttribute('aria-activedescendant', options[2]?.id);
    await user.keyboard('{Enter}');
    expect(picked).toHaveBeenCalledWith(sampleCategories()[2]?.id ?? '');
  });

  it('chooses an entry and shows its name and line in the field', async () => {
    const user = userEvent.setup();
    renderWithCategories(<Harness />);
    await open(user);
    await user.click(
      await screen
        .findByRole('option', { name: /Hosting & Domains/ })
        .then((o) => within(o).getAllByRole('button')[0] as HTMLElement),
    );
    const field = await screen.findByRole('button', { name: 'Kategorie: Hosting & Domains' });
    expect(field).toHaveTextContent('Zeile 50 · Kz 228');
  });

  it('finds entries by the explanation, not only by the name', async () => {
    const user = userEvent.setup();
    renderWithCategories(<Harness />);
    const search = await open(user);
    await screen.findAllByRole('option');
    await user.type(search, 'porto');
    const hits = await screen.findAllByRole('option');
    expect(hits).toHaveLength(1);
    expect(hits[0]).toHaveTextContent('Bürobedarf, Porto, Fachliteratur');
    await user.clear(search);
    await user.type(search, 'webhosting');
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('Hosting & Domains');
  });

  it('says so when nothing matches', async () => {
    const user = userEvent.setup();
    renderWithCategories(<Harness />);
    const search = await open(user);
    await user.type(search, 'xyzzy');
    expect(await screen.findByText('Keine Kategorie für „xyzzy“.')).toBeInTheDocument();
  });

  it('limits the entries to the direction', async () => {
    const user = userEvent.setup();
    renderWithCategories(<Harness direction="income" />);
    await open(user);
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(1);
    expect(options[0]).toHaveTextContent('Umsätze aus Rechnungen');
  });

  it('marks a favourite with the star and moves it to the section "Favoriten"', async () => {
    const user = userEvent.setup();
    const { calls } = renderWithCategories(<Harness />);
    await open(user);
    expect(screen.queryByText('Favoriten')).not.toBeInTheDocument();
    await user.click(
      await screen.findByRole('button', { name: 'Als Favorit markieren: Hosting & Domains' }),
    );
    expect(await screen.findByText('Favoriten')).toBeInTheDocument();
    expect(calls.some((call) => call.method === 'PUT' && call.url.endsWith('/favorite'))).toBe(
      true,
    );
    const first = (await screen.findAllByRole('option'))[0];
    expect(first).toHaveTextContent('Hosting & Domains');
    expect(
      within(first as HTMLElement).getByRole('button', {
        name: 'Favorit entfernen: Hosting & Domains',
      }),
    ).toHaveAttribute('aria-pressed', 'true');
  });

  it('marks the highlighted entry as favourite with Shift+Enter', async () => {
    const user = userEvent.setup();
    const { state } = renderWithCategories(<Harness />);
    await open(user);
    await screen.findAllByRole('option');
    await user.keyboard('{Shift>}{Enter}{/Shift}');
    await waitFor(() => {
      expect(state.categories.some((item) => item.isFavorite)).toBe(true);
    });
  });

  it('shows an error with "Erneut versuchen"', async () => {
    const user = userEvent.setup();
    renderWithCategories(<Harness />, { overrides: { 'GET ': () => apiFailure(500, 'INTERNAL') } });
    await open(user);
    expect(await screen.findByRole('button', { name: 'Erneut versuchen' })).toBeInTheDocument();
  });
});
