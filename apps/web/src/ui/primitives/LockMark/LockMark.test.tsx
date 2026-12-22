import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it } from 'vitest';
import { LockMark } from './LockMark.tsx';

describe('LockMark', () => {
  it('icon (default): only the lock, with the name "festgeschrieben"', () => {
    render(<LockMark data-testid="m" />);
    expect(screen.getByRole('img', { name: 'festgeschrieben' })).toBeInTheDocument();
    expect(screen.getByTestId('m')).toHaveClass('gap-0');
  });

  it('icon: a given label replaces the name ("abgeschlossen")', () => {
    render(<LockMark label="abgeschlossen" />);
    expect(screen.getByRole('img', { name: 'abgeschlossen' })).toBeInTheDocument();
  });

  it('icon with tooltip: the lock is focusable and the date shows on focus', async () => {
    const user = userEvent.setup();
    render(<LockMark tooltip="Festgeschrieben am 02.06.2027" />);
    await user.tab();
    expect(
      screen.getByRole('img', { name: 'festgeschrieben' }).parentElement?.parentElement,
    ).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Festgeschrieben am 02.06.2027');
  });

  it('document: the badge says the word, the meta line the date and the way', () => {
    render(
      <LockMark variant="document" meta="am 02.06.2027 · ändern nur per Rechnungskorrektur" />,
    );
    expect(screen.getByText('Festgeschrieben')).toBeInTheDocument();
    expect(screen.getByText(/ändern nur per Rechnungskorrektur/)).toHaveClass('text-muted');
  });

  it('field: a sentence that can describe the read-only field', () => {
    render(
      <>
        <input
          aria-describedby="why"
          readOnly
          aria-label="Rechnungsnummer"
          defaultValue="RE-2044"
        />
        <LockMark id="why" variant="field" label="Vergeben beim Festschreiben – nicht änderbar." />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Rechnungsnummer' })).toHaveAccessibleDescription(
      'Vergeben beim Festschreiben – nicht änderbar.',
    );
  });

  it('period: semibold, in the text colour, with the period as text', () => {
    render(<LockMark variant="period" label="Mai 2027 abgeschlossen" data-testid="m" />);
    expect(screen.getByTestId('m')).toHaveClass('font-semibold', 'text-default');
    expect(screen.getByTestId('m')).toHaveTextContent('Mai 2027 abgeschlossen');
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('inline: lock and text without further styling', () => {
    render(
      <LockMark
        variant="inline"
        label="Mai 2027 abgeschlossen – Zuordnung lösen ist hier nicht möglich."
      />,
    );
    expect(screen.getByText(/Zuordnung lösen/)).toBeInTheDocument();
  });

  it('passes ref, className and native attributes on every variant', () => {
    const ref = createRef<HTMLSpanElement>();
    render(
      <>
        <LockMark ref={ref} className="ml-2" data-testid="a" />
        <LockMark variant="period" label="2026 abgeschlossen" className="ml-2" data-testid="b" />
        <LockMark variant="document" className="ml-2" data-testid="c" />
      </>,
    );
    expect(ref.current).toBe(screen.getByTestId('a'));
    for (const id of ['a', 'b', 'c']) expect(screen.getByTestId(id)).toHaveClass('ml-2');
  });
});
