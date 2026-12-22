import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Banner } from './Banner.tsx';

describe('Banner', () => {
  it('is a status for info, warning and locked and an alert for critical', () => {
    render(
      <>
        <Banner title="A" />
        <Banner tone="warning" title="B" />
        <Banner tone="locked" title="C" />
        <Banner tone="critical" title="D" />
      </>,
    );
    expect(screen.getAllByRole('status')).toHaveLength(3);
    expect(screen.getByRole('alert')).toHaveTextContent('D');
  });

  it('says the tone as a word for screen readers', () => {
    render(<Banner tone="warning" title="Grenze nähert sich" />);
    expect(screen.getByRole('status')).toHaveTextContent('Warnung: Grenze nähert sich');
  });

  it('shows the explanation and the action', async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    render(
      <Banner
        tone="critical"
        title="2 Rechnungen nicht zugestellt"
        action={
          <button type="button" onClick={onClick}>
            Erneut senden
          </button>
        }
      >
        Prüfe das Passwort.
      </Banner>,
    );
    expect(screen.getByText('Prüfe das Passwort.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Erneut senden' }));
    expect(onClick).toHaveBeenCalled();
  });

  it('is dismissible only with onDismiss and reaches the button by keyboard', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();
    const { rerender } = render(<Banner title="X" onDismiss={onDismiss} />);
    await user.tab();
    expect(screen.getByRole('button', { name: 'Hinweis schließen' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onDismiss).toHaveBeenCalledTimes(1);
    rerender(<Banner title="X" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<Banner ref={ref} title="X" className="mt-4" data-x="1" variant="page" />);
    expect(ref.current).toHaveClass('mt-4', 'border-b-hairline');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
