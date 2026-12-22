import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { StatTile, StatTileRow } from './StatTile.tsx';

describe('StatTile', () => {
  it('shows label, value, reference and extra line', () => {
    render(
      <StatTile
        label="Kleinunternehmergrenze"
        value="12.480,00 €"
        of="von 25.000,00 €"
        sub="49,9 % erreicht"
      />,
    );
    expect(screen.getByText('Kleinunternehmergrenze')).toBeInTheDocument();
    expect(screen.getByText('12.480,00 €', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('von 25.000,00 €')).toBeInTheDocument();
    expect(screen.getByText('49,9 % erreicht')).toBeInTheDocument();
  });

  it('size lg uses the large figure', () => {
    render(<StatTile label="Gewinn" value="10.164,60 €" size="lg" />);
    expect(screen.getByText('10.164,60 €').className).toContain('text-figure');
    expect(screen.getByText('10.164,60 €').className).not.toContain('text-figure-sm');
  });

  it('a comparison is symbol + word, also for screen readers, without signal colour', () => {
    const { container } = render(
      <StatTile
        label="Einnahmen"
        value="12.480,00 €"
        comparison={{ direction: 'up', text: '21 % mehr als im Vorjahreszeitraum' }}
      />,
    );
    expect(screen.getByText('gestiegen:', { exact: false })).toHaveClass('sr-only');
    expect(
      screen.getByText('21 % mehr als im Vorjahreszeitraum', { exact: false }),
    ).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/status-(positive|critical)/);
  });

  it('as a link the whole tile is one link with the arrow', () => {
    render(<StatTile label="Ausstehend" value="160,08 €" href="/rechnungen?status=offen" />);
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/rechnungen?status=offen');
    expect(link).toHaveTextContent('Ausstehend');
    expect(link).toHaveTextContent('160,08 €');
  });

  it('the marker is a silent colour mark', () => {
    const { container } = render(<StatTile label="Einnahmen" value="1" marker="income" />);
    expect(container.querySelector('[aria-hidden="true"].bg-chart-income')).toBeInTheDocument();
  });

  it('passes ref, className and attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<StatTile ref={ref} label="A" value="1" className="mt-2" data-testid="t" />);
    expect(ref.current).toBe(screen.getByTestId('t'));
    expect(ref.current).toHaveClass('mt-2');
  });
});

describe('StatTileRow', () => {
  it('loading: one skeleton per tile, aria-busy and one status; labels and values are not shown', () => {
    const { container } = render(
      <StatTileRow loading aria-label="Kennzahlen">
        <StatTile label="Gewinn" value="1" />
        <StatTile label="Einnahmen" value="2" />
      </StatTileRow>,
    );
    expect(screen.getByRole('group', { name: 'Kennzahlen' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Kennzahlen werden geladen');
    expect(screen.queryByText('Gewinn')).toBeNull();
    expect(container.querySelectorAll('[aria-hidden="true"]')).toHaveLength(2);
  });

  it('not loading: the tiles show; variants set the classes', () => {
    const { rerender } = render(
      <StatTileRow aria-label="Reihe">
        <StatTile label="Gewinn" value="1" />
      </StatTileRow>,
    );
    expect(screen.getByText('Gewinn')).toBeInTheDocument();
    expect(screen.getByRole('group')).toHaveClass('border-b-hairline');
    rerender(
      <StatTileRow aria-label="Reihe" variant="divided" className="mt-2">
        <StatTile label="Gewinn" value="1" />
      </StatTileRow>,
    );
    expect(screen.getByRole('group')).not.toHaveClass('border-b-hairline');
    expect(screen.getByRole('group')).toHaveClass('mt-2');
  });
});
