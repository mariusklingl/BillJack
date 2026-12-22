import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { meterPosition } from './meter.ts';
import { Progress, ProgressMeter } from './Progress.tsx';

describe('meterPosition', () => {
  it('places the limit at 83.3 % and clamps the bar at 100', () => {
    expect(meterPosition(2500000, 2500000)).toBeCloseTo(83.33, 1);
    expect(meterPosition(9000000, 2500000)).toBe(100);
    expect(meterPosition(-5, 2500000)).toBe(0);
    expect(meterPosition(5, 0)).toBe(0);
  });
});

describe('Progress', () => {
  it('is a progress bar named by its number, with the values for assistive technology', () => {
    render(<Progress value={6} max={14} label="erledigt" />);
    const bar = screen.getByRole('progressbar', { name: '6 von 14 erledigt' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '14');
    expect(bar).toHaveAttribute('aria-valuenow', '6');
  });

  it('fills as far as the share, also at zero', () => {
    const { rerender } = render(<Progress value={3} max={8} />);
    const fill = () => screen.getByRole('progressbar').firstElementChild as HTMLElement;
    expect(fill().style.getPropertyValue('--bar')).toBe('37.5%');
    rerender(<Progress value={0} max={14} />);
    expect(fill().style.getPropertyValue('--bar')).toBe('0%');
  });

  it('announces when it is done and ticks the sentence', () => {
    const { rerender } = render(
      <Progress
        value={13}
        max={14}
        label="erledigt"
        description="Noch 1, dann ist der Juni fertig."
      />,
    );
    expect(screen.queryByRole('status')).toBeNull();
    rerender(<Progress value={14} max={14} label="erledigt" description="Der Juni ist fertig." />);
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent('Der Juni ist fertig.');
    expect(status.querySelector('svg')).toBeInTheDocument();
  });

  it('can be fluid and aligned to the end; passes ref, className and attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <Progress ref={ref} fluid align="end" value={1} max={2} className="mt-2" data-testid="p" />,
    );
    const root = screen.getByTestId('p');
    expect(ref.current).toBe(root);
    expect(root).toHaveClass('w-full', 'items-end', 'mt-2');
  });
});

describe('ProgressMeter', () => {
  it('is a meter whose value text names amount, limit, projection and state', () => {
    render(
      <ProgressMeter
        label="Kleinunternehmergrenze 2027"
        value={1248000}
        limit={2500000}
        state="near"
        projection={2140000}
      />,
    );
    const meter = screen.getByRole('meter', { name: 'Kleinunternehmergrenze 2027' });
    expect(meter).toHaveAttribute('aria-valuenow', '1248000');
    expect(meter).toHaveAttribute('aria-valuemax', '2500000');
    expect(meter.getAttribute('aria-valuetext')).toBe(
      '12.480,00\u00a0€ von 25.000,00\u00a0€, hochgerechnet 21.400,00\u00a0€, nahe an der Grenze',
    );
  });

  it('shows the state as a word, in all three states', () => {
    const { rerender } = render(
      <ProgressMeter label="Grenze" value={100000} limit={2500000} state="under" />,
    );
    expect(screen.getByText('unter der Grenze')).toBeInTheDocument();
    rerender(<ProgressMeter label="Grenze" value={2100000} limit={2500000} state="near" />);
    expect(screen.getByText('nahe an der Grenze')).toBeInTheDocument();
    rerender(<ProgressMeter label="Grenze" value={2564000} limit={2500000} state="over" />);
    expect(screen.getByText('über der Grenze')).toBeInTheDocument();
    expect(screen.getByRole('meter')).toHaveAttribute('aria-valuemax', '2564000');
  });

  it('draws the limit solid and the projection dashed (form, not only colour)', () => {
    const { container } = render(
      <ProgressMeter
        label="Grenze"
        value={100000}
        limit={2500000}
        state="under"
        projection={1490000}
      />,
    );
    const lines = container.querySelectorAll('[role="meter"] > span');
    expect(lines).toHaveLength(2);
    expect(lines[0]).toHaveClass('border-dashed');
    expect(lines[1]).not.toHaveClass('border-dashed');
    expect(screen.getByText(/Hochrechnung/)).toHaveTextContent('(60 %)');
  });

  it('works without a projection and passes className and attributes', () => {
    render(
      <ProgressMeter
        label="Grenze"
        value={1}
        limit={100}
        state="under"
        className="mt-2"
        data-testid="m"
      />,
    );
    expect(screen.getByTestId('m')).toHaveClass('mt-2');
    expect(screen.queryByText(/Hochrechnung/)).toBeNull();
  });
});
