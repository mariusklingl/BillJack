import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CoverageTimeline, type CoverageSegment } from './index.ts';

const SEGMENTS: CoverageSegment[] = [
  { key: 'c1', kind: 'covered', from: '2026-12-01', to: '2027-03-31' },
  { key: 'g1', kind: 'gap', from: '2027-04-01', to: '2027-05-02' },
  { key: 'k1', kind: 'confirmed', from: '2027-05-03', to: '2027-05-10' },
  { key: 'x', kind: 'covered', from: '2025-01-01', to: '2025-12-31' },
];

const props = { title: 'Kontoauszüge 2027', from: '2027-01-01', to: '2027-12-31' } as const;

describe('CoverageTimeline', () => {
  it('is a figure named by its caption with the bars hidden from assistive technology', () => {
    const { container } = render(
      <CoverageTimeline {...props} meta="Geschäftskonto" segments={SEGMENTS} />,
    );
    expect(screen.getByRole('figure', { name: 'Kontoauszüge 2027' })).toBeInTheDocument();
    expect(screen.getByText('Geschäftskonto')).toBeInTheDocument();
    for (const svg of container.querySelectorAll('svg')) {
      expect(svg.closest('[aria-hidden="true"]')).not.toBeNull();
    }
  });

  it('names every stretch in a table in words – kind, period (cut to the window) and days', () => {
    render(<CoverageTimeline {...props} segments={SEGMENTS} />);
    const table = screen.getByRole('table', { name: 'Kontoauszüge 2027' });
    const rows = within(table).getAllByRole('row').slice(1);
    // The stretch of 2025 lies outside the window; December 2026 is cut to 01.01.
    expect(rows.map((row) => row.textContent)).toEqual([
      'Abgedeckt01.01.2027 – 31.03.202790 Tage',
      'Lücke01.04.2027 – 02.05.202732 Tage',
      'Keine Bewegungen bestätigt03.05.2027 – 10.05.20278 Tage',
    ]);
    expect(within(table).getByRole('rowheader', { name: 'Lücke' })).toBeInTheDocument();
  });

  it('puts what the caller renders into the last column of its row', () => {
    render(
      <CoverageTimeline
        {...props}
        segments={SEGMENTS}
        renderActions={(segment) =>
          segment.kind === 'gap' ? <button type="button">Bestätigen</button> : null
        }
      />,
    );
    const gapRow = screen.getByRole('rowheader', { name: 'Lücke' }).closest('tr');
    expect(gapRow).not.toBeNull();
    if (gapRow) expect(within(gapRow).getByRole('button', { name: 'Bestätigen' })).toBeVisible();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(screen.getByRole('columnheader', { name: 'Aktion' })).toBeInTheDocument();
  });

  it('has no action column without actions', () => {
    render(<CoverageTimeline {...props} segments={SEGMENTS} />);
    expect(screen.queryByRole('columnheader', { name: 'Aktion' })).toBeNull();
  });

  it('says so when nothing lies in the window, and shows a loading state', () => {
    const { rerender } = render(
      <CoverageTimeline {...props} segments={[SEGMENTS[3] as CoverageSegment]} />,
    );
    expect(screen.getByText('Keine Angaben für diesen Zeitraum.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
    rerender(<CoverageTimeline {...props} segments={[]} state="empty" emptyText="Noch nichts." />);
    expect(screen.getByText('Noch nichts.')).toBeInTheDocument();
    rerender(<CoverageTimeline {...props} segments={[]} state="loading" />);
    expect(screen.getByRole('figure')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('Kontoauszüge 2027 wird geladen')).toBeInTheDocument();
  });

  it('marks today with a word when it lies in the window', () => {
    const { container, rerender } = render(
      <CoverageTimeline {...props} segments={SEGMENTS} today="2027-06-15" />,
    );
    expect(container.textContent).toContain('heute');
    rerender(<CoverageTimeline {...props} segments={SEGMENTS} today="2028-01-15" />);
    expect(container.textContent).not.toContain('heute');
  });

  it('passes className and native attributes to the figure', () => {
    render(
      <CoverageTimeline {...props} segments={SEGMENTS} className="extra" data-testid="timeline" />,
    );
    expect(screen.getByTestId('timeline')).toHaveClass('extra');
  });
});
