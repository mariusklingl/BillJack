import { render, screen } from '@testing-library/react';
import { Lock } from 'lucide-react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Badge } from './Badge.tsx';
import { STATUS_KEYS, StatusBadge } from './StatusBadge.tsx';

describe('Badge', () => {
  it('shows symbol and word; the symbol is decorative, the word carries the meaning', () => {
    render(
      <Badge tone="positive" icon={Lock}>
        Bezahlt
      </Badge>,
    );
    const badge = screen.getByText('Bezahlt');
    expect(badge).toHaveClass('text-status-positive');
    expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });

  it('is not interactive: no role, no tab stop', () => {
    render(<Badge icon={Lock}>Offen</Badge>);
    const badge = screen.getByText('Offen');
    expect(badge.tagName).toBe('SPAN');
    expect(badge).not.toHaveAttribute('tabindex');
    expect(badge).not.toHaveAttribute('role');
  });

  it('has a plain variant without frame and a count variant without icon', () => {
    render(
      <>
        <Badge variant="plain" icon={Lock}>
          sicher
        </Badge>
        <Badge variant="count" icon={Lock} aria-label="8 offen">
          8
        </Badge>
      </>,
    );
    expect(screen.getByText('sicher')).toHaveClass('border-0', 'p-0');
    const count = screen.getByLabelText('8 offen');
    expect(count).toHaveClass('min-w-badge', 'justify-center');
    expect(count.querySelector('svg')).toBeNull();
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <Badge ref={ref} className="ml-2" data-x="1">
        Entwurf
      </Badge>,
    );
    expect(ref.current).toBe(screen.getByText('Entwurf'));
    expect(ref.current).toHaveClass('ml-2');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});

describe('StatusBadge', () => {
  it('gives every status its word, tone and symbol', () => {
    const { container } = render(
      <>
        {STATUS_KEYS.map((status) => (
          <StatusBadge key={status} status={status} />
        ))}
      </>,
    );
    expect(container.querySelectorAll('span > svg')).toHaveLength(STATUS_KEYS.length);
    expect(screen.getByText('Überfällig')).toHaveClass('text-status-critical');
    expect(screen.getByText('Festgeschrieben')).toHaveClass('text-default');
    expect(screen.getByText('Betrag weicht ab')).toHaveClass('border-0');
    expect(screen.getByText('Kein Beleg')).toHaveClass('text-status-neutral');
  });

  it('can switch to the plain variant', () => {
    render(<StatusBadge status="certain" variant="plain" />);
    expect(screen.getByText('sicher')).toHaveClass('border-0');
  });
});
