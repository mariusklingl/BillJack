import { render, screen } from '@testing-library/react';
import { Lock } from 'lucide-react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Icon } from './Icon.tsx';

describe('Icon', () => {
  it('is decorative by default', () => {
    const { container } = render(<Icon icon={Lock} />);
    const svg = container.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg).not.toHaveAttribute('role');
  });

  it('gets a role and a name when it carries meaning on its own', () => {
    render(<Icon icon={Lock} label="Festgeschrieben" />);
    expect(screen.getByRole('img', { name: 'Festgeschrieben' })).toBeInTheDocument();
  });

  it('uses the three sizes of the design system with their stroke', () => {
    const { container } = render(
      <>
        <Icon icon={Lock} size="sm" />
        <Icon icon={Lock} />
        <Icon icon={Lock} size="lg" />
      </>,
    );
    const [sm, md, lg] = Array.from(container.querySelectorAll('svg'));
    expect(sm).toHaveClass('size-icon-sm');
    expect(sm).toHaveAttribute('stroke-width', '2');
    expect(md).toHaveClass('size-icon');
    expect(md).toHaveAttribute('stroke-width', '1.75');
    expect(lg).toHaveClass('size-icon-lg');
    expect(lg).toHaveAttribute('stroke-width', '1.75');
  });

  it('passes className last, ref and native attributes', () => {
    const ref = createRef<SVGSVGElement>();
    render(<Icon icon={Lock} ref={ref} className="text-muted" data-testid="icon" />);
    expect(ref.current).toBe(screen.getByTestId('icon'));
    expect(ref.current).toHaveClass('text-muted', 'size-icon');
  });
});
