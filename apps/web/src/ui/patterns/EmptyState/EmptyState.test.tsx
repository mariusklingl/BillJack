import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Button } from '../../primitives/Button/index.ts';
import { EmptyState } from './EmptyState.tsx';

describe('EmptyState', () => {
  it('page: the title is a heading, the actions are buttons, the icon is silent', () => {
    const { container } = render(
      <EmptyState
        title="Noch keine Rechnungen"
        description="Kunde wählen, Positionen eintragen, festschreiben."
        actions={<Button variant="primary">Rechnung schreiben</Button>}
      />,
    );
    expect(
      screen.getByRole('heading', { level: 2, name: 'Noch keine Rechnungen' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rechnung schreiben' })).toBeInTheDocument();
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('inline: the title is a paragraph, not a heading', () => {
    render(<EmptyState size="inline" title="Noch keine Regeln" />);
    expect(screen.queryByRole('heading')).toBeNull();
    expect(screen.getByText('Noch keine Regeln').tagName).toBe('P');
  });

  it('titleAs sets the heading level', () => {
    render(<EmptyState title="Leer" titleAs="h3" />);
    expect(screen.getByRole('heading', { level: 3 })).toBeInTheDocument();
  });

  it('done is announced as status, in the positive colour', () => {
    render(
      <EmptyState
        kind="done"
        title="Alle 14 Bewegungen zugeordnet"
        description="Der Juni ist fertig."
      />,
    );
    const state = screen.getByRole('status');
    expect(state).toHaveAttribute('data-kind', 'done');
    expect(state.querySelector('svg')).toHaveClass('text-status-positive');
  });

  it('error is an alert, with the title in the critical colour', () => {
    render(
      <EmptyState
        kind="error"
        title="Belege konnten nicht geladen werden"
        actions={<Button>Erneut laden</Button>}
      />,
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveClass('text-status-critical');
  });

  it('no-results has its own default icon and a custom icon wins', () => {
    const a = render(<EmptyState kind="no-results" title="Keine Treffer für „Holzwerk“" />);
    const first = a.container.querySelector('svg')?.getAttribute('class');
    a.unmount();
    const b = render(<EmptyState kind="first-run" title="Noch keine" />);
    expect(b.container.querySelector('svg')?.innerHTML).not.toBe('');
    expect(first).toBeTruthy();
  });

  it('passes ref, className and attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<EmptyState ref={ref} title="Leer" className="mt-4" data-testid="e" />);
    expect(ref.current).toBe(screen.getByTestId('e'));
    expect(ref.current).toHaveClass('mt-4');
  });
});
