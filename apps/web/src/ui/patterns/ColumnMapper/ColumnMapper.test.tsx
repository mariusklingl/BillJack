import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ColumnMapper, type ColumnMapperField, type ColumnMapperValue } from './ColumnMapper.tsx';

const COLUMNS = ['Datum', 'Name', 'Zweck', 'Info', 'Betrag', ''];
const SAMPLES = [
  ['03.03.2027', 'Bäckerei Sonnenkorn', 'RE-2044', '', '1.234,50', ''],
  ['05.03.2027', '', 'Rechnung 88213', 'Kunde 42', '-10,71', ''],
];
const FIELDS: ColumnMapperField[] = [
  { key: 'date', label: 'Datum', required: true },
  { key: 'name', label: 'Gegenpartei' },
  { key: 'text', label: 'Verwendungszweck', multiple: true },
];

function Harness({
  initial,
  onChange,
  errors,
}: {
  initial: ColumnMapperValue;
  onChange?: (value: Record<string, number[]>) => void;
  errors?: Record<string, string>;
}) {
  const [value, setValue] = useState<ColumnMapperValue>(initial);
  return (
    <ColumnMapper
      aria-label="Zuordnung"
      columns={COLUMNS}
      fields={FIELDS}
      samples={SAMPLES}
      value={value}
      onChange={(next) => {
        setValue(next);
        onChange?.(next);
      }}
      {...(errors ? { errors } : {})}
    />
  );
}

describe('ColumnMapper', () => {
  it('names each target field, marks required ones and shows an example of the chosen column', () => {
    render(<Harness initial={{ date: [0], name: [1], text: [] }} />);
    const date = screen.getByRole('combobox', { name: /Datum/ });
    expect(date).toHaveTextContent('Datum');
    expect(date).toBeRequired();
    expect(screen.getByText('Beispiel: 03.03.2027')).toBeInTheDocument();
    expect(screen.getByText('Beispiel: Bäckerei Sonnenkorn')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Gegenpartei' })).not.toBeRequired();
    expect(screen.getByRole('group', { name: /Verwendungszweck/ })).toBeInTheDocument();
  });

  it('is used with the keyboard: Tab to a field, Enter opens, arrows and Enter choose', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={{ date: [], name: [], text: [] }} onChange={onChange} />);
    await user.tab();
    const date = screen.getByRole('combobox', { name: /Datum/ });
    expect(date).toHaveFocus();
    expect(date).toHaveTextContent('Spalte wählen');
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    // A required field offers no "nicht zugeordnet".
    expect(screen.queryByRole('option', { name: 'nicht zugeordnet' })).toBeNull();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenLastCalledWith({ date: [1], name: [], text: [] });
  });

  it('a column fills one field: choosing it elsewhere moves it; "nicht zugeordnet" clears', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={{ date: [0], name: [1], text: [] }} onChange={onChange} />);
    await user.click(screen.getByRole('combobox', { name: /Datum/ }));
    // The option says which field holds the column.
    const option = await screen.findByRole('option', { name: 'Name' });
    expect(option).toHaveTextContent('bei Gegenpartei');
    await user.click(option);
    expect(onChange).toHaveBeenLastCalledWith({ date: [1], name: [], text: [] });

    await user.click(screen.getByRole('combobox', { name: 'Gegenpartei' }));
    await user.click(await screen.findByRole('option', { name: 'Datum' }));
    expect(onChange).toHaveBeenLastCalledWith({ date: [1], name: [0], text: [] });
    await user.click(screen.getByRole('combobox', { name: 'Gegenpartei' }));
    await user.click(await screen.findByRole('option', { name: 'nicht zugeordnet' }));
    expect(onChange).toHaveBeenLastCalledWith({ date: [1], name: [], text: [] });
  });

  it('several columns for one field: added in order, joined in the example, removed one by one', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<Harness initial={{ date: [0], name: [], text: [2] }} onChange={onChange} />);
    await user.click(screen.getByRole('combobox', { name: 'Verwendungszweck, Spalte 2' }));
    await user.click(await screen.findByRole('option', { name: 'Info' }));
    expect(onChange).toHaveBeenLastCalledWith({ date: [0], name: [], text: [2, 3] });
    expect(screen.getByText('Beispiel: RE-2044 Kunde 42')).toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: 'Verwendungszweck, Spalte 1' }));
    await user.click(await screen.findByRole('option', { name: 'nicht zugeordnet' }));
    expect(onChange).toHaveBeenLastCalledWith({ date: [0], name: [], text: [3] });
  });

  it('names a column without header by its number and shows errors at the field', async () => {
    const user = userEvent.setup();
    render(
      <Harness
        initial={{ date: [], name: [], text: [] }}
        errors={{ date: 'Wähle die Spalte mit dem Datum.' }}
      />,
    );
    const date = screen.getByRole('combobox', { name: /Datum/ });
    expect(date).toHaveAttribute('aria-invalid', 'true');
    expect(date).toHaveAccessibleDescription('Wähle die Spalte mit dem Datum.');
    await user.click(date);
    expect(await screen.findByRole('option', { name: 'Spalte 6' })).toBeInTheDocument();
  });

  it('passes native attributes and className to its root', () => {
    render(
      <ColumnMapper
        aria-label="Leer"
        className="mt-4"
        columns={COLUMNS}
        fields={FIELDS}
        value={{}}
        onChange={() => undefined}
        disabled
      />,
    );
    const root = screen.getByLabelText('Leer');
    expect(root).toHaveClass('mt-4');
    expect(root).toHaveAttribute('role', 'group');
    expect(screen.getByRole('combobox', { name: /Datum/ })).toBeDisabled();
  });
});
