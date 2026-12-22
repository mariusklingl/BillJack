import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { DetailPage } from './DetailPage.tsx';

describe('DetailPage', () => {
  it('keeps the order header → banner → primary → secondary (reading and tab order)', () => {
    const { container } = render(
      <DetailPage
        header={<h1>RE-2044</h1>}
        banner={<p>Storniert durch GU-1003</p>}
        primary={<p>Dokument</p>}
        secondary={<p>Fakten</p>}
      />,
    );
    const text = container.textContent;
    const order = ['RE-2044', 'Storniert', 'Dokument', 'Fakten'].map((word) => text.indexOf(word));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });

  it('works without a banner and passes ref and className', () => {
    const ref = createRef<HTMLDivElement>();
    render(
      <DetailPage ref={ref} className="extra" header="h" primary="p" secondary="s" data-x="1" />,
    );
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
