import { render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Chart, niceMax } from './index.ts';

const MONTHS = ['Jan', 'Feb', 'Mär'] as const;
const SERIES = {
  income: [261000, 180000, null],
  expense: [41295, 22000, null],
  profit: [219705, 158000, null],
  totals: { income: 441000, expense: 63295, profit: 377705 },
};

describe('Chart bars', () => {
  it('is a figure named by its caption, with the plot hidden and a table as the accessible version', () => {
    const { container } = render(
      <Chart title="Monatsverlauf" meta="Januar bis März 2027" series={SERIES} months={MONTHS} />,
    );
    expect(screen.getByRole('figure', { name: 'Monatsverlauf' })).toBeInTheDocument();
    expect(screen.getByText('Januar bis März 2027')).toBeInTheDocument();
    expect(container.querySelector('svg')?.closest('[aria-hidden="true"]')).not.toBeNull();
    const table = screen.getByRole('table');
    expect(within(table).getByRole('rowheader', { name: 'Einnahmen' })).toBeInTheDocument();
    expect(within(table).getByRole('rowheader', { name: 'Gewinn' })).toBeInTheDocument();
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((h) => h.textContent),
    ).toEqual(['in €', 'Jan', 'Feb', 'Mär', 'Summe']);
  });

  it('shows cents without the euro sign, and a dash for a month without values', () => {
    render(<Chart title="Monatsverlauf" series={SERIES} months={MONTHS} />);
    expect(screen.getByText('2.610,00')).toBeInTheDocument();
    expect(screen.getByText('412,95')).toBeInTheDocument();
    expect(screen.getAllByText('–').length).toBeGreaterThanOrEqual(3);
  });

  it('marks the running month with a word, not only with a pattern', () => {
    render(<Chart title="Monatsverlauf" series={SERIES} months={MONTHS} currentIndex={1} />);
    expect(screen.getByRole('columnheader', { name: 'Feb (lfd.)' })).toBeInTheDocument();
    expect(screen.getByText('Feb · lfd.')).toBeInTheDocument();
  });

  it('shows no profit row and no sums when the caller did not pass them (it does not calculate)', () => {
    render(
      <Chart title="Monatsverlauf" series={{ income: [1000], expense: [500] }} months={['Jan']} />,
    );
    expect(screen.queryByRole('rowheader', { name: 'Gewinn' })).not.toBeInTheDocument();
  });

  it('loading: busy figure with one status and no numbers', () => {
    render(<Chart title="Monatsverlauf" series={SERIES} months={MONTHS} state="loading" />);
    expect(screen.getByRole('figure')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Monatsverlauf wird geladen');
    expect(screen.queryByText('2.610,00')).not.toBeInTheDocument();
  });

  it('empty: says so in the plot and keeps the table', () => {
    render(
      <Chart
        title="Monatsverlauf"
        series={{ income: [null], expense: [null] }}
        months={['Jan']}
        state="empty"
        emptyText="Noch keine Buchungen in 2027"
      />,
    );
    expect(screen.getByText('Noch keine Buchungen in 2027')).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
  });

  it('picks round axis maxima: 1,000 € steps up to 10,000 €, 5,000 € above', () => {
    expect(niceMax(261000)).toBe(300000);
    expect(niceMax(0)).toBe(100000);
    expect(niceMax(1_000_000)).toBe(1_000_000);
    expect(niceMax(1_000_001)).toBe(1_500_000);
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLElement>();
    render(
      <Chart ref={ref} className="extra" data-x="1" title="t" series={SERIES} months={MONTHS} />,
    );
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});

describe('Chart line', () => {
  const POINTS = [
    { date: '2027-01-01', cents: 100000 },
    { date: '2027-03-01', cents: 150000 },
    { date: '2027-06-11', cents: 130000 },
  ];

  it('shows the end value with its date and a hidden table with all points', () => {
    render(<Chart variant="line" title="Kontostand" series={POINTS} />);
    expect(screen.getAllByText('1.300,00 €').length).toBeGreaterThan(0);
    expect(screen.getByText('Stand 11.06.2027')).toBeInTheDocument();
    expect(screen.getAllByRole('row')).toHaveLength(4);
  });

  it('draws a limit with its label', () => {
    render(
      <Chart
        variant="line"
        title="Umsatz"
        series={POINTS}
        limit={{ cents: 2500000, label: 'Grenze 25.000 €' }}
      />,
    );
    expect(screen.getByText('Grenze 25.000 €')).toBeInTheDocument();
  });
});
