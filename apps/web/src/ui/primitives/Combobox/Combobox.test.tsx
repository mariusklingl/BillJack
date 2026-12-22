import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FormField } from '../FormField/index.ts';
import { Combobox, type ComboboxOption } from './Combobox.tsx';

const OPTIONS: readonly ComboboxOption[] = [
  { value: 'a', label: 'Tischlerei Holzwerk GmbH', meta: '1003', group: 'Kunden' },
  { value: 'b', label: 'Bäckerei Sonnenkorn', meta: '1004', group: 'Kunden' },
  { value: 'c', label: 'Druckerei Nordlicht', meta: 'L-12', group: 'Lieferanten' },
];

describe('Combobox', () => {
  it('has the combobox role, aria-autocomplete and is collapsed at first', () => {
    render(<Combobox aria-label="Kontakt" options={OPTIONS} />);
    const input = screen.getByRole('combobox', { name: 'Kontakt' });
    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('filters while typing, ignoring umlaut spelling, and searches the meta text', async () => {
    const user = userEvent.setup();
    render(<Combobox aria-label="Kontakt" options={OPTIONS} />);
    const input = screen.getByRole('combobox');
    await user.type(input, 'baecker');
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    expect(screen.getByRole('option')).toHaveTextContent('Bäckerei Sonnenkorn');
    await user.clear(input);
    await user.type(input, 'L-12');
    expect(screen.getByRole('option')).toHaveTextContent('Druckerei Nordlicht');
  });

  it('moves with arrows (aria-activedescendant), chooses with Enter and shows the label', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(<Combobox aria-label="Kontakt" options={OPTIONS} onValueChange={onValueChange} />);
    const input = screen.getByRole('combobox');
    await user.click(input);
    expect(input).toHaveAttribute('aria-expanded', 'true');
    const options = await screen.findAllByRole('option');
    expect(input).toHaveAttribute('aria-activedescendant', options[0]?.id);
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant', options[1]?.id);
    await user.keyboard('{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('b');
    expect(input).toHaveValue('Bäckerei Sonnenkorn');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).toHaveFocus();
  });

  it('Escape closes and resets the text to the chosen value', async () => {
    const user = userEvent.setup();
    render(<Combobox aria-label="Kontakt" options={OPTIONS} defaultValue="a" />);
    const input = screen.getByRole('combobox');
    await user.click(input);
    await user.type(input, 'xyz');
    await user.keyboard('{Escape}');
    expect(input).toHaveValue('Tischlerei Holzwerk GmbH');
    expect(input).toHaveAttribute('aria-expanded', 'false');
  });

  it('says so when nothing matches and offers "Neu anlegen" with onCreate', async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(<Combobox aria-label="Kontakt" options={OPTIONS} onCreate={onCreate} />);
    await user.type(screen.getByRole('combobox'), 'Holzbau Nord');
    expect(await screen.findByText('Kein Treffer für „Holzbau Nord“.')).toBeInTheDocument();
    const create = screen.getByRole('option', { name: 'Neu anlegen: „Holzbau Nord“' });
    expect(create).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(onCreate).toHaveBeenCalledWith('Holzbau Nord');
  });

  it('calls onSearch with the text and does not filter itself then', async () => {
    const user = userEvent.setup();
    const onSearch = vi.fn();
    render(<Combobox aria-label="Kontakt" options={OPTIONS} onSearch={onSearch} />);
    await user.type(screen.getByRole('combobox'), 'zz');
    expect(onSearch).toHaveBeenLastCalledWith('zz');
    expect(await screen.findAllByRole('option')).toHaveLength(3);
  });

  it('announces a running search with a status row and aria-busy', async () => {
    const user = userEvent.setup();
    render(<Combobox aria-label="Kontakt" options={[]} loading />);
    const input = screen.getByRole('combobox');
    expect(input).toHaveAttribute('aria-busy', 'true');
    await user.click(input);
    expect(await screen.findByRole('status')).toHaveTextContent('Wird gesucht …');
  });

  it('is disabled and takes error state and description from a FormField', () => {
    render(
      <>
        <Combobox aria-label="A" options={OPTIONS} disabled />
        <FormField label="Kontakt" error="Wähle einen Kontakt.">
          <Combobox options={OPTIONS} />
        </FormField>
      </>,
    );
    expect(screen.getByRole('combobox', { name: 'A' })).toBeDisabled();
    const field = screen.getByRole('combobox', { name: 'Kontakt' });
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription('Wähle einen Kontakt.');
  });

  it('passes ref and native attributes to the input and className to the frame', () => {
    const ref = createRef<HTMLInputElement>();
    render(
      <Combobox ref={ref} aria-label="X" options={OPTIONS} className="w-sidebar" data-x="1" />,
    );
    const input = screen.getByRole('combobox');
    expect(ref.current).toBe(input);
    expect(input).toHaveAttribute('data-x', '1');
    expect(input.parentElement).toHaveClass('w-sidebar');
  });
});
