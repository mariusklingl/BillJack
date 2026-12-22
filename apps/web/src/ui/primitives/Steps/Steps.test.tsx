import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Steps, type StepItem } from './Steps.tsx';

const ITEMS: StepItem[] = [
  { label: '1 Datei wählen', state: 'done', href: '#schritt-1' },
  { label: '2 Vorschau', state: 'done' },
  { label: '3 Ergebnis', state: 'current' },
  { label: '4 Abschluss', state: 'todo' },
];

describe('Steps', () => {
  it('is a list named "Schritte" with the current step marked', () => {
    render(<Steps items={ITEMS} />);
    expect(screen.getByRole('list', { name: 'Schritte' })).toBeInTheDocument();
    const current = screen.getByRole('listitem', { current: 'step' });
    expect(current).toHaveTextContent('3 Ergebnis');
    expect(current).toHaveClass('font-semibold');
  });

  it('says "erledigt" for finished steps, not by colour only', () => {
    render(<Steps items={ITEMS} />);
    expect(screen.getAllByText(/\(erledigt\)/)).toHaveLength(2);
    expect(screen.getAllByRole('listitem')[3]).toHaveClass('text-hint');
  });

  it('only a finished step with a target is a link; the Tab key reaches nothing else', async () => {
    const user = userEvent.setup();
    render(<Steps items={ITEMS} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link', { name: '1 Datei wählen' })).toHaveAttribute(
      'href',
      '#schritt-1',
    );
    await user.tab();
    expect(screen.getByRole('link')).toHaveFocus();
    await user.tab();
    expect(document.body).toHaveFocus();
  });

  it('compact: hides the other steps and shows "Schritt 3 von 4" for the eye only', () => {
    render(<Steps items={ITEMS} compact />);
    const items = screen.getAllByRole('listitem', { hidden: true });
    expect(items[0]).toHaveClass('hidden');
    expect(items[2]).not.toHaveClass('hidden');
    const count = screen.getByText('Schritt 3 von 4');
    expect(count).toHaveAttribute('aria-hidden', 'true');
  });

  it('compact="narrow" hides them only below the breakpoint', () => {
    render(<Steps items={ITEMS} compact="narrow" />);
    expect(screen.getAllByRole('listitem', { hidden: true })[0]).toHaveClass('max-narrow:hidden');
    expect(screen.getByText('Schritt 3 von 4')).toHaveClass('narrow:hidden');
  });

  it('shows no count when not compact', () => {
    render(<Steps items={ITEMS} />);
    expect(screen.queryByText(/Schritt 3 von/)).toBeNull();
  });

  it('passes ref, className and native attributes (own aria-label wins)', () => {
    const ref = createRef<HTMLOListElement>();
    render(<Steps ref={ref} items={ITEMS} className="mt-2" aria-label="Einrichtung" data-x="1" />);
    const list = screen.getByRole('list', { name: 'Einrichtung' });
    expect(ref.current).toBe(list);
    expect(list).toHaveClass('mt-2');
    expect(list).toHaveAttribute('data-x', '1');
  });
});
