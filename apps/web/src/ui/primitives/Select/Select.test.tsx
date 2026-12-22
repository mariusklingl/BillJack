import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FormField } from '../FormField/index.ts';
import { Select } from './Select.tsx';

const OPTIONS = [
  { value: '7', label: '7 Tage' },
  { value: '14', label: '14 Tage' },
  { value: '30', label: '30 Tage', disabled: true },
] as const;

describe('Select', () => {
  it('shows the placeholder, then the chosen label', () => {
    render(
      <>
        <Select aria-label="Leer" options={OPTIONS} placeholder="Ziel wählen" />
        <Select aria-label="Gewählt" options={OPTIONS} defaultValue="14" />
      </>,
    );
    expect(screen.getByRole('combobox', { name: 'Leer' })).toHaveTextContent('Ziel wählen');
    expect(screen.getByRole('combobox', { name: 'Gewählt' })).toHaveTextContent('14 Tage');
  });

  it('opens with Enter, moves with arrows, chooses with Enter and reports the value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select aria-label="Ziel" options={OPTIONS} defaultValue="7" onValueChange={onValueChange} />,
    );
    await user.tab();
    const trigger = screen.getByRole('combobox', { name: 'Ziel' });
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('14');
    expect(trigger).toHaveTextContent('14 Tage');
  });

  it('closes with Escape without a change', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    render(
      <Select aria-label="Ziel" options={OPTIONS} defaultValue="7" onValueChange={onValueChange} />,
    );
    await user.click(screen.getByRole('combobox'));
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it('marks disabled options and offers groups', async () => {
    const user = userEvent.setup();
    render(
      <Select
        aria-label="Einheit"
        groups={[
          { label: 'Zeit', options: [{ value: 'h', label: 'Stunde' }] },
          { label: 'Menge', options: [{ value: 'p', label: 'Pauschale', disabled: true }] },
        ]}
      />,
    );
    await user.click(screen.getByRole('combobox'));
    expect(await screen.findByRole('option', { name: 'Stunde' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Pauschale' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByText('Zeit')).toBeInTheDocument();
  });

  it('is disabled with `disabled` and gets aria-invalid and its description from a FormField', () => {
    render(
      <>
        <Select aria-label="A" options={OPTIONS} disabled />
        <FormField label="Konto" error="Wähle ein Konto.">
          <Select options={OPTIONS} />
        </FormField>
      </>,
    );
    expect(screen.getByRole('combobox', { name: 'A' })).toBeDisabled();
    const field = screen.getByRole('combobox', { name: 'Konto' });
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription('Wähle ein Konto.');
  });

  it('passes ref, className and native attributes to the trigger', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Select ref={ref} aria-label="X" options={OPTIONS} className="w-sidebar" data-x="1" />);
    const trigger = screen.getByRole('combobox');
    expect(ref.current).toBe(trigger);
    expect(trigger).toHaveClass('w-sidebar');
    expect(trigger).toHaveAttribute('data-x', '1');
  });
});
