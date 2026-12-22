import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { KeyboardBar } from './KeyboardBar.tsx';

const ITEMS = [
  { keys: ['J', 'K'], label: 'nächste / vorige' },
  { keys: ['↵'], label: 'Vorschlag annehmen' },
  { keys: ['G', 'Z'], sequence: true, label: 'zum Zuordnen' },
];

describe('KeyboardBar', () => {
  it('is a list named "Tastaturkürzel" with one entry per shortcut', () => {
    render(<KeyboardBar items={ITEMS} />);
    const list = screen.getByRole('list', { name: 'Tastaturkürzel' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);
    expect(within(list).getByText('Vorschlag annehmen')).toBeInTheDocument();
  });

  it('a sequence says "G, dann Z" to screen readers; alternatives are separate marks', () => {
    render(<KeyboardBar items={ITEMS} />);
    expect(screen.getByRole('group', { name: 'G, dann Z' })).toBeInTheDocument();
    expect(screen.getAllByText('J')).toHaveLength(1);
    expect(screen.getAllByText('K')).toHaveLength(1);
  });

  it('a disabled entry stays in place and is marked', () => {
    render(<KeyboardBar items={[{ keys: ['↵'], label: 'kein Vorschlag', disabled: true }]} />);
    const item = screen.getByText('kein Vorschlag').closest('li');
    expect(item).toHaveAttribute('data-disabled');
    expect(item).toHaveClass('text-hint');
  });

  it('showAll adds "Alle Kürzel ?"; with a handler it is a button', async () => {
    const onShowAll = vi.fn();
    const { rerender } = render(<KeyboardBar items={ITEMS} showAll />);
    expect(screen.getByText('Alle Kürzel', { exact: false })).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
    rerender(<KeyboardBar items={ITEMS} showAll onShowAll={onShowAll} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /Alle Kürzel/ }));
    expect(onShowAll).toHaveBeenCalled();
  });

  it('footer has the hairline above', () => {
    render(<KeyboardBar items={ITEMS} variant="footer" />);
    expect(screen.getByRole('list')).toHaveClass('border-t-hairline');
  });

  it('passes ref, className, aria-label and attributes', () => {
    const ref = createRef<HTMLUListElement>();
    render(
      <KeyboardBar ref={ref} items={ITEMS} className="mt-2" aria-label="Kürzel" data-testid="k" />,
    );
    expect(ref.current).toBe(screen.getByTestId('k'));
    expect(screen.getByRole('list', { name: 'Kürzel' })).toHaveClass('mt-2');
  });
});
