import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { EditorPage } from './EditorPage.tsx';

const SLOTS = {
  header: <h1>Neue Rechnung</h1>,
  form: <form aria-label="Rechnung">Formular</form>,
  preview: <section aria-label="Vorschau">Blatt</section>,
  narrowNotice: <p>Am Telefon nicht vorgesehen</p>,
} as const;

describe('EditorPage', () => {
  it('keeps the DOM order form → preview, also when the document stands at the start', () => {
    const { container, rerender } = render(<EditorPage {...SLOTS} />);
    const order = () => {
      const text = container.textContent;
      return text.indexOf('Formular') < text.indexOf('Blatt');
    };
    expect(order()).toBe(true);
    rerender(<EditorPage {...SLOTS} side="start" />);
    expect(order()).toBe(true);
    expect(screen.getByLabelText('Vorschau').parentElement).toHaveClass('order-first');
  });

  it('puts the footer under the form and not under the preview', () => {
    render(<EditorPage {...SLOTS} footer={<ul aria-label="Tastaturkürzel" />} />);
    const footer = screen.getByRole('list', { name: 'Tastaturkürzel' });
    expect(screen.getByRole('form', { name: 'Rechnung' }).parentElement).toContainElement(footer);
  });

  it('carries a notice for narrow screens that stays out of the way above 768 px', () => {
    render(<EditorPage {...SLOTS} />);
    expect(screen.getByText('Am Telefon nicht vorgesehen').parentElement).toHaveClass(
      'narrow:hidden',
    );
  });

  it('passes ref, className and native attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<EditorPage ref={ref} className="extra" data-x="1" {...SLOTS} />);
    expect(ref.current).toHaveClass('extra');
    expect(ref.current).toHaveAttribute('data-x', '1');
  });
});
