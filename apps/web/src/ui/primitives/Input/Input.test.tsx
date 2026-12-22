import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Search } from 'lucide-react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Input } from './Input.tsx';

describe('Input', () => {
  it('is a textbox with its accessible name and takes keyboard input', async () => {
    const user = userEvent.setup();
    render(<Input aria-label="Betreff" />);
    await user.tab();
    const input = screen.getByRole('textbox', { name: 'Betreff' });
    expect(input).toHaveFocus();
    await user.keyboard('Hallo');
    expect(input).toHaveValue('Hallo');
  });

  it('renders a textarea for multiline and auto-growing text', () => {
    render(
      <>
        <Input multiline aria-label="Text" />
        <Input multiline="auto" aria-label="Notiz" />
      </>,
    );
    const text = screen.getByRole('textbox', { name: 'Text' });
    expect(text.tagName).toBe('TEXTAREA');
    expect(text).toHaveAttribute('rows', '3');
    expect(screen.getByRole('textbox', { name: 'Notiz' })).toHaveClass(
      'field-sizing-content',
      'resize-none',
    );
  });

  it('shows icon and addon around the control', () => {
    const { container } = render(<Input aria-label="Suche" icon={Search} addon="Std." />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('Std.')).toBeInTheDocument();
  });

  it('marks an error with aria-invalid and a warning without it', () => {
    render(
      <>
        <Input aria-label="Fehler" invalid />
        <Input aria-label="Warnung" warning />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Fehler' })).toBeInvalid();
    const warning = screen.getByRole('textbox', { name: 'Warnung' });
    expect(warning).not.toHaveAttribute('aria-invalid');
    expect(warning.parentElement).toHaveClass('border-status-warning');
  });

  it('cannot be edited when disabled, can be focused and copied when read-only', async () => {
    const user = userEvent.setup();
    render(
      <>
        <Input aria-label="Aus" disabled defaultValue="x" />
        <Input aria-label="Lesen" readOnly defaultValue="RE-2044" />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Aus' })).toBeDisabled();
    const readOnly = screen.getByRole('textbox', { name: 'Lesen' });
    await user.tab();
    expect(readOnly).toHaveFocus();
    await user.keyboard('abc');
    expect(readOnly).toHaveValue('RE-2044');
  });

  it('passes ref and native attributes to the control, className to the frame', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Input ref={ref} aria-label="X" className="w-sidebar" inputMode="decimal" data-x="1" />);
    const input = screen.getByRole('textbox', { name: 'X' });
    expect(ref.current).toBe(input);
    expect(input).toHaveAttribute('inputmode', 'decimal');
    expect(input).toHaveAttribute('data-x', '1');
    expect(input.parentElement).toHaveClass('w-sidebar');
  });
});
