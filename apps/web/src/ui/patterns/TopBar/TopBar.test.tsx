import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TopBar } from './TopBar.tsx';

describe('TopBar', () => {
  it('is a banner landmark with title and actions', () => {
    render(
      <TopBar title="Rechnungen">
        <button type="button">Suchen</button>
      </TopBar>,
    );
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByText('Rechnungen')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Suchen' })).toBeInTheDocument();
  });

  it('has no navigation button unless asked for', () => {
    render(<TopBar />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('aria-expanded follows the state of the navigation', async () => {
    const user = userEvent.setup();
    const toggle = vi.fn();
    const { rerender } = render(<TopBar onNavToggle={toggle} navControls="drawer" />);
    const button = screen.getByRole('button', { name: 'Navigation öffnen' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveAttribute('aria-controls', 'drawer');
    await user.click(button);
    expect(toggle).toHaveBeenCalledOnce();
    rerender(<TopBar onNavToggle={toggle} navOpen />);
    expect(screen.getByRole('button', { name: 'Navigation öffnen' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('forwards className', () => {
    render(<TopBar className="w-label" />);
    expect(screen.getByRole('banner')).toHaveClass('w-label');
  });
});
