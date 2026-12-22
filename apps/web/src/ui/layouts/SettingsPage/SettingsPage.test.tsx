import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { SettingsPage } from './SettingsPage.tsx';

describe('SettingsPage', () => {
  it('puts the navigation before the sections (tab order) and keeps both', () => {
    const { container } = render(
      <SettingsPage
        header={<h1>Einstellungen</h1>}
        nav={<nav aria-label="Bereiche">Unternehmen</nav>}
        sections={<section aria-label="Unternehmen">Abschnitt</section>}
      />,
    );
    const text = container.textContent;
    expect(text.indexOf('Unternehmen')).toBeLessThan(text.indexOf('Abschnitt'));
    expect(screen.getByRole('navigation', { name: 'Bereiche' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Unternehmen' })).toBeInTheDocument();
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<SettingsPage ref={ref} className="extra" data-x="1" header="h" nav="n" sections="s" />);
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
