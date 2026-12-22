import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Card } from './Card.tsx';

describe('Card', () => {
  it('is a region named by its heading, an h2 by default', () => {
    render(
      <Card title="Offene Arbeit">
        <Card.Section label="Verwendungszweck">x</Card.Section>
      </Card>,
    );
    expect(screen.getByRole('region', { name: 'Offene Arbeit' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Offene Arbeit' })).toBeInTheDocument();
    expect(screen.getByText('Verwendungszweck')).toBeInTheDocument();
  });

  it('uses h3 inside another section', () => {
    render(<Card title="Fakten" headingLevel={3} />);
    expect(screen.getByRole('heading', { level: 3 })).toBeInTheDocument();
  });

  it('shows meta and footer; the section variant has no box', () => {
    render(
      <Card variant="section" title="T" meta="3" footer={<button type="button">Los</button>} />,
    );
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Los' })).toBeInTheDocument();
    expect(screen.getByRole('region')).not.toHaveClass('border-hairline');
  });

  it('is not interactive as a whole', () => {
    render(<Card title="T">x</Card>);
    expect(screen.getByRole('region')).not.toHaveAttribute('tabindex');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLElement>();
    render(<Card ref={ref} title="T" className="mt-4" data-x="1" />);
    expect(ref.current).toHaveClass('mt-4');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
