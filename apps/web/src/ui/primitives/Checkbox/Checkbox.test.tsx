import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { FormField } from '../FormField/index.ts';
import { Checkbox } from './Checkbox.tsx';

describe('Checkbox', () => {
  it('is a checkbox named by its label, toggled by Space and by clicking the text', async () => {
    const user = userEvent.setup();
    render(<Checkbox label="Rechnung per E-Mail senden" />);
    const box = screen.getByRole('checkbox', { name: 'Rechnung per E-Mail senden' });
    await user.tab();
    expect(box).toHaveFocus();
    await user.keyboard(' ');
    expect(box).toBeChecked();
    await user.click(screen.getByText('Rechnung per E-Mail senden'));
    expect(box).not.toBeChecked();
  });

  it('reports the new state through onCheckedChange when controlled', async () => {
    const user = userEvent.setup();
    const seen = vi.fn();
    function Controlled() {
      const [on, setOn] = useState(false);
      return (
        <Checkbox
          label="X"
          checked={on}
          onCheckedChange={(next) => {
            seen(next);
            setOn(next);
          }}
        />
      );
    }
    render(<Controlled />);
    await user.click(screen.getByRole('checkbox'));
    expect(seen).toHaveBeenCalledWith(true);
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('shows "indeterminate" as the mixed state, not as checked', () => {
    render(
      <Checkbox
        aria-label="Alle auswählen"
        checked="indeterminate"
        onCheckedChange={() => undefined}
      />,
    );
    const box = screen.getByRole('checkbox', { name: 'Alle auswählen' });
    expect((box as HTMLInputElement).indeterminate).toBe(true);
    expect(box).toBePartiallyChecked();
  });

  it('shows the description as accessible description text and keeps it when disabled', () => {
    render(<Checkbox disabled label="Senden" description="Erst möglich, wenn ein Konto da ist." />);
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.getByText('Erst möglich, wenn ein Konto da ist.')).toBeInTheDocument();
  });

  it('is invalid with `invalid` and inside a FormField with an error', () => {
    render(
      <>
        <Checkbox aria-label="A" invalid />
        <FormField label="Prüfung" error="Bestätige.">
          <Checkbox label="B" />
        </FormField>
      </>,
    );
    expect(screen.getByRole('checkbox', { name: 'A' })).toBeInvalid();
    expect(screen.getByRole('checkbox', { name: /B/ })).toBeInvalid();
  });

  it('passes ref and native attributes to the input and className to the label', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Checkbox ref={ref} aria-label="X" name="agree" value="1" className="mt-4" />);
    const box = screen.getByRole('checkbox');
    expect(ref.current).toBe(box);
    expect(box).toHaveAttribute('name', 'agree');
    expect(box.closest('label')).toHaveClass('mt-4');
  });
});
