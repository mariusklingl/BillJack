import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { ListPage } from './ListPage.tsx';

describe('ListPage', () => {
  it('puts header, toolbar and table in this order', () => {
    const { container } = render(
      <ListPage
        header={<h1>Rechnungen</h1>}
        tabs={<div>Tabs</div>}
        filters={<div>Filter</div>}
        table={<table aria-label="Rechnungen" />}
      />,
    );
    const text = container.textContent;
    expect(text.indexOf('Rechnungen')).toBeLessThan(text.indexOf('Tabs'));
    expect(text.indexOf('Tabs')).toBeLessThan(text.indexOf('Filter'));
    expect(screen.getByRole('table', { name: 'Rechnungen' })).toBeInTheDocument();
  });

  it('replaces tabs and filters by the bulk bar while rows are selected', () => {
    render(
      <ListPage
        header={<h1>Rechnungen</h1>}
        tabs={<div>Tabs</div>}
        filters={<div>Filter</div>}
        bulk={<span>2 ausgewählt</span>}
        table={<div>Tabelle</div>}
      />,
    );
    expect(screen.getByText('2 ausgewählt')).toBeInTheDocument();
    expect(screen.queryByText('Tabs')).not.toBeInTheDocument();
    expect(screen.queryByText('Filter')).not.toBeInTheDocument();
  });

  it('keeps the filters in one row beside the tabs; it wraps only on a narrow screen', () => {
    render(
      <ListPage
        header={<h1>Rechnungen</h1>}
        tabs={<div>Tabs</div>}
        filters={<div>Filter</div>}
        table={<div>Tabelle</div>}
      />,
    );
    const row = screen.getByText('Filter').parentElement;
    expect(row).toHaveClass('flex-none', 'items-center', 'max-narrow:flex-wrap');
    expect(row).not.toHaveClass('flex-wrap');
  });

  it('has no toolbar without tabs, filters and bulk', () => {
    const { container } = render(<ListPage header={<h1>Titel</h1>} table={<div>Tabelle</div>} />);
    expect(container.firstElementChild?.children).toHaveLength(2);
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<ListPage ref={ref} className="extra" data-x="1" header="h" table="t" />);
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
