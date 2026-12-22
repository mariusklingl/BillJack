import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { WorkbenchPage } from './WorkbenchPage.tsx';

describe('WorkbenchPage', () => {
  it('shows header, filters, queue and panel in reading order', () => {
    const { container } = render(
      <WorkbenchPage
        header={<h1>Zuordnen</h1>}
        filters={<div>Offen 8</div>}
        queue={<table aria-label="Warteschlange" />}
        panel={<section aria-label="Bearbeitung">Karte</section>}
      />,
    );
    const text = container.textContent;
    const order = ['Zuordnen', 'Offen 8', 'Karte'].map((word) => text.indexOf(word));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(screen.getByRole('table', { name: 'Warteschlange' })).toBeInTheDocument();
  });

  it('hides the panel below 768 px and shows the hint there instead', () => {
    render(
      <WorkbenchPage
        header="h"
        queue="q"
        panel={<section aria-label="Bearbeitung">Karte</section>}
        narrowHint={<p>Mehr Möglichkeiten am größeren Bildschirm.</p>}
      />,
    );
    expect(screen.getByLabelText('Bearbeitung').parentElement).toHaveClass('max-narrow:hidden');
    expect(screen.getByText(/Mehr Möglichkeiten/).parentElement).toHaveClass('narrow:hidden');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<WorkbenchPage ref={ref} className="extra" data-x="1" header="h" queue="q" panel="p" />);
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
