import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Skeleton, SkeletonStatus } from './Skeleton.tsx';

describe('Skeleton', () => {
  it('is silent for assistive technology and not focusable', () => {
    const { container } = render(<Skeleton />);
    const bar = container.firstElementChild as HTMLElement;
    expect(bar).toHaveAttribute('aria-hidden', 'true');
    expect(bar).not.toHaveAttribute('tabindex');
  });

  it('takes its width as a share of the row', () => {
    const { container } = render(<Skeleton width="60%" />);
    expect(
      (container.firstElementChild as HTMLElement).style.getPropertyValue('--skeleton-width'),
    ).toBe('60%');
  });

  it('draws on paper with the document line colour', () => {
    const { container } = render(<Skeleton surface="paper" shape="title" />);
    expect(container.firstElementChild).toHaveClass('bg-doc-line', 'h-5');
  });

  it('announces a loading area once through a status text', () => {
    render(
      <div aria-busy="true">
        <SkeletonStatus>Rechnungen werden geladen</SkeletonStatus>
        <Skeleton />
        <Skeleton />
      </div>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('Rechnungen werden geladen');
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLSpanElement>();
    render(<Skeleton ref={ref} className="mt-2" data-x="1" />);
    expect(ref.current).toHaveClass('mt-2');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });

  it('builds the compositions without text', () => {
    const { container } = render(
      <>
        <Skeleton.Stat />
        <Skeleton.Document />
      </>,
    );
    expect(container.textContent).toBe('');
  });
});
