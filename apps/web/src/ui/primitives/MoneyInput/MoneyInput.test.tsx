import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FormField } from '../FormField/index.ts';
import { MoneyInput, type MoneyInputProps } from './MoneyInput.tsx';

function Harness(props: Partial<MoneyInputProps> & { start?: number | null }) {
  const { start = null, ...rest } = props;
  const [cents, setCents] = useState<number | null>(start);
  return (
    <>
      <MoneyInput
        aria-label="Einzelpreis in Euro"
        value={cents}
        onValueChange={(next) => {
          setCents(next);
          rest.onValueChange?.(next);
        }}
        {...rest}
      />
      <output data-testid="cents">{cents === null ? 'null' : String(cents)}</output>
    </>
  );
}

const field = () => screen.getByRole('textbox', { name: 'Einzelpreis in Euro' });
const cents = () => screen.getByTestId('cents').textContent;

describe('MoneyInput', () => {
  it('shows an empty field with the placeholder 0,00 and the currency as addon', () => {
    render(<Harness />);
    expect(field()).toHaveValue('');
    expect(field()).toHaveAttribute('placeholder', '0,00');
    expect(field()).toHaveAttribute('inputmode', 'decimal');
    expect(screen.getByText('€')).toBeInTheDocument();
  });

  it('formats a value with thousands dot and two decimals, negatives with the real minus', () => {
    render(
      <>
        <Harness start={123456} />
        <MoneyInput aria-label="Korrektur" value={-3031} allowNegative />
      </>,
    );
    expect(field()).toHaveValue('1.234,56');
    expect(screen.getByRole('textbox', { name: 'Korrektur' })).toHaveValue('\u221230,31');
  });

  it('reads "1.234,56", "1234,5" and ",5" and formats on leaving the field', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(field(), '1.234,56');
    expect(field()).toHaveValue('1.234,56');
    await user.tab();
    expect(cents()).toBe('123456');

    await user.clear(field());
    await user.type(field(), '1234,5');
    expect(field()).toHaveValue('1234,5'); // raw while typing
    await user.tab();
    expect(cents()).toBe('123450');
    expect(field()).toHaveValue('1.234,50');

    await user.clear(field());
    await user.type(field(), ',5');
    await user.tab();
    expect(cents()).toBe('50');
    expect(field()).toHaveValue('0,50');
  });

  it('turns "1234.5" into 1.234,50', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(field(), '1234.5');
    await user.tab();
    expect(cents()).toBe('123450');
    expect(field()).toHaveValue('1.234,50');
  });

  it('commits on Enter, too', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(field(), '39,9{Enter}');
    expect(cents()).toBe('3990');
    expect(field()).toHaveValue('39,90');
  });

  it('drops letters and the minus sign unless negative amounts are allowed', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(field(), '-1a2');
    expect(field()).toHaveValue('12');
  });

  it('allows a negative amount only with allowNegative', async () => {
    const user = userEvent.setup();
    render(<Harness allowNegative />);
    await user.type(field(), '-30,31');
    await user.tab();
    expect(cents()).toBe('-3031');
    expect(field()).toHaveValue('\u221230,31');
  });

  it('pastes a clipboard amount', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(field());
    await user.paste('2.070,00 €');
    await user.tab();
    expect(cents()).toBe('207000');
    expect(field()).toHaveValue('2.070,00');
  });

  it('empties to null', async () => {
    const user = userEvent.setup();
    render(<Harness start={500} />);
    await user.clear(field());
    await user.tab();
    expect(cents()).toBe('null');
  });

  it('marks unreadable text as invalid, keeps it, and does not report a value', async () => {
    const user = userEvent.setup();
    const onValueChange = vi.fn();
    const onUnreadableChange = vi.fn();
    render(<Harness onValueChange={onValueChange} onUnreadableChange={onUnreadableChange} />);
    await user.type(field(), '1,234.56');
    await user.tab();
    expect(field()).toBeInvalid();
    expect(field()).toHaveValue('1,234.56');
    expect(onValueChange).not.toHaveBeenCalled();
    expect(onUnreadableChange).toHaveBeenLastCalledWith(true);
    await user.clear(field());
    await user.type(field(), '12');
    expect(field()).not.toBeInvalid();
  });

  it('Escape restores the value from before the edit', async () => {
    const user = userEvent.setup();
    render(<Harness start={3990} />);
    await user.click(field());
    await user.clear(field());
    await user.type(field(), '1');
    await user.keyboard('{Escape}');
    expect(field()).toHaveValue('39,90');
    expect(cents()).toBe('3990');
  });

  it('never yields a float', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(field(), '19,99');
    await user.tab();
    expect(Number.isInteger(Number(cents()))).toBe(true);
    expect(cents()).toBe('1999');
  });

  it('shows the code for a foreign currency', () => {
    render(<MoneyInput aria-label="X" value={1000} currency="USD" />);
    expect(screen.getByText('USD')).toBeInTheDocument();
  });

  it('is disabled; read-only cannot be edited but is focusable', async () => {
    const user = userEvent.setup();
    render(
      <>
        <MoneyInput aria-label="Aus" value={100} disabled />
        <MoneyInput aria-label="Lesen" value={100} readOnly />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Aus' })).toBeDisabled();
    const readOnly = screen.getByRole('textbox', { name: 'Lesen' });
    await user.tab();
    expect(readOnly).toHaveFocus();
    await user.keyboard('5');
    expect(readOnly).toHaveValue('1,00');
  });

  it('takes error state and description from a FormField', () => {
    render(
      <FormField label="Betrag" error="Gib einen Betrag wie 39,99 ein.">
        <MoneyInput />
      </FormField>,
    );
    expect(screen.getByRole('textbox', { name: 'Betrag' })).toBeInvalid();
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription(
      'Gib einen Betrag wie 39,99 ein.',
    );
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLInputElement>();
    render(<MoneyInput ref={ref} aria-label="X" className="w-sidebar" data-x="1" />);
    expect(ref.current).toBe(screen.getByRole('textbox'));
    expect(ref.current).toHaveAttribute('data-x', '1');
    expect(ref.current?.parentElement).toHaveClass('w-sidebar');
  });
});
