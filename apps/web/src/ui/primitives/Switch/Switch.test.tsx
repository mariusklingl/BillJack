import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Switch } from './Switch.tsx';

describe('Switch', () => {
  it('has the switch role and is toggled by Space', async () => {
    const user = userEvent.setup();
    const onCheckedChange = vi.fn();
    render(<Switch label="Rechnung automatisch senden" onCheckedChange={onCheckedChange} />);
    const toggle = screen.getByRole('switch', { name: 'Rechnung automatisch senden' });
    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard(' ');
    expect(toggle).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalledWith(true);
  });

  it('cannot be toggled when disabled; the description stays', async () => {
    const user = userEvent.setup();
    render(<Switch disabled label="Senden" description="Kein Konto." />);
    const toggle = screen.getByRole('switch');
    await user.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Kein Konto.')).toBeInTheDocument();
  });

  it('works without a visible label when it has an aria-label', () => {
    render(<Switch aria-label="Erledigte zeigen" defaultChecked />);
    expect(screen.getByRole('switch', { name: 'Erledigte zeigen' })).toBeChecked();
  });

  it('puts the switch last in the between layout and passes ref / className', () => {
    const ref = createRef<HTMLInputElement>();
    render(<Switch ref={ref} layout="between" label="X" className="mt-2" data-x="1" />);
    const toggle = screen.getByRole('switch');
    expect(ref.current).toBe(toggle);
    expect(toggle).toHaveAttribute('data-x', '1');
    expect(toggle.closest('label')).toHaveClass('mt-2', 'justify-between');
  });
});
