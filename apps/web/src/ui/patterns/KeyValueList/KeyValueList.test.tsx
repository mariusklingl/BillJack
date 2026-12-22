import { render, screen, within } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { Amount } from '../../primitives/Amount/index.ts';
import { KeyValueList } from './KeyValueList.tsx';

const ITEMS = [
  { label: 'Rechnungsnr.', value: 'RE-2044' },
  { label: 'Kunde', value: 'Bäckerei Sonnenkorn', sub: 'Kundennr. 1001' },
  { label: 'Fällig', value: '21.06.2027', sub: 'in 7 Tagen' },
  { label: 'Betrag', value: <Amount value={3999} /> },
];

describe('KeyValueList', () => {
  it('is a description list: each label names its value', () => {
    render(<KeyValueList items={ITEMS} aria-label="Fakten" />);
    const list = screen.getByLabelText('Fakten');
    expect(list.tagName).toBe('DL');
    expect(list.querySelectorAll('dt')).toHaveLength(4);
    const due = screen.getByText('Fällig').closest('div');
    expect(due?.querySelector('dd')).toHaveTextContent('21.06.2027');
    expect(due?.querySelector('dd')).toHaveTextContent('in 7 Tagen');
  });

  it('renders a ReactNode value (Amount)', () => {
    render(<KeyValueList items={ITEMS} />);
    expect(screen.getByText('Betrag').closest('div')).toHaveTextContent('39,99');
  });

  it('shows a dash or the sentence for a missing value, in the hint colour', () => {
    render(
      <KeyValueList
        items={[
          { label: 'Rechnungsnr.', value: null, empty: 'wird beim Festschreiben vergeben' },
          { label: 'Gesendet', value: undefined },
        ]}
      />,
    );
    expect(screen.getByText('wird beim Festschreiben vergeben')).toHaveClass('text-hint');
    expect(screen.getByText('–')).toHaveClass('text-hint');
  });

  it('a locked value carries the lock (LockMark) in front', () => {
    render(<KeyValueList items={[{ label: 'Betrag', value: '39,99 €', locked: true }]} />);
    const dd = screen.getByText('Betrag').closest('div')?.querySelector('dd');
    expect(
      within(dd as HTMLElement).getByRole('img', { name: 'festgeschrieben' }),
    ).toBeInTheDocument();
  });

  it('shows a hint under the label', () => {
    render(
      <KeyValueList
        items={[
          { label: 'Geschäftskonto', value: '6.842,17 €', hint: 'Stand: Import vom 11.06.2027' },
        ]}
      />,
    );
    expect(screen.getByText('Stand: Import vom 11.06.2027')).toBeInTheDocument();
  });

  it('loading: values become skeletons, the labels stay, aria-busy is set', () => {
    const { container } = render(<KeyValueList items={ITEMS} loading aria-label="Fakten" />);
    expect(screen.getByText('Kunde')).toBeInTheDocument();
    expect(screen.queryByText('RE-2044')).toBeNull();
    expect(container.querySelector('dl')).toHaveAttribute('aria-busy', 'true');
    expect(container.querySelectorAll('dd [aria-hidden="true"]').length).toBeGreaterThanOrEqual(4);
  });

  it('layout, columns and density change the classes', () => {
    const { container, rerender } = render(<KeyValueList items={ITEMS} />);
    const dl = () => container.querySelector('dl') as HTMLElement;
    expect(dl()).not.toHaveClass('gap-y-4');
    rerender(<KeyValueList items={ITEMS} layout="stacked" columns={2} />);
    expect(dl()).toHaveClass('gap-y-4', 'gap-x-8');
    rerender(<KeyValueList items={ITEMS} layout="stacked" density="compact" />);
    expect(dl()).toHaveClass('gap-y-3');
  });

  it('passes ref, className and attributes', () => {
    const ref = createRef<HTMLDListElement>();
    render(<KeyValueList ref={ref} items={ITEMS} className="mt-2" data-testid="kv" />);
    expect(ref.current).toBe(screen.getByTestId('kv'));
    expect(ref.current).toHaveClass('mt-2');
  });
});
