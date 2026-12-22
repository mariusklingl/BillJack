import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { Suggestion } from './suggestion.ts';
import { SuggestionCard } from './SuggestionCard.tsx';

const MATCH: Suggestion = {
  kind: 'match',
  confidence: 'certain',
  source: 'rule',
  subject: {
    title: 'Rechnung RE-2044',
    detail: 'Bäckerei Sonnenkorn · offen, fällig 21.06.2027',
    amount: 3999,
  },
  reason: 'Gleicher Betrag, RE-2044 im Verwendungszweck.',
  consequence: 'Danach gilt RE-2044 als bezahlt am 11.06.2027.',
};
const CATEGORY: Suggestion = {
  kind: 'category',
  confidence: 'likely',
  source: 'ai',
  subject: { title: 'Hosting & Server' },
  reason: 'Die letzten 5 Lastschriften lagen in dieser Kategorie.',
};

describe('SuggestionCard', () => {
  it('shows label, confidence, source, subject with amount, reason and consequence', () => {
    render(<SuggestionCard suggestion={MATCH} />);
    expect(screen.getByText('Vorschlag')).toBeInTheDocument();
    expect(screen.getByText('sicher')).toBeInTheDocument();
    expect(screen.getByText('Quelle: Regel')).toBeInTheDocument();
    expect(screen.getByText('Rechnung RE-2044')).toBeInTheDocument();
    expect(screen.getByText('39,99', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('Gleicher Betrag, RE-2044 im Verwendungszweck.')).toBeInTheDocument();
    expect(screen.getByText('Danach gilt RE-2044 als bezahlt am 11.06.2027.')).toBeInTheDocument();
  });

  it('the words follow the kind', () => {
    const { rerender } = render(<SuggestionCard suggestion={MATCH} />);
    expect(screen.getByRole('button', { name: /Zuordnen/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ablehnen' })).toBeInTheDocument();
    rerender(<SuggestionCard suggestion={CATEGORY} />);
    expect(screen.getByRole('button', { name: /Übernehmen/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Andere wählen' })).toBeInTheDocument();
    expect(screen.getByText('Quelle: KI')).toBeInTheDocument();
    expect(screen.getByText('wahrscheinlich')).toBeInTheDocument();
  });

  it('a receipt suggestion is labelled as receipt data, with a foreign currency', () => {
    render(
      <SuggestionCard
        suggestion={{
          kind: 'receipt',
          confidence: 'likely',
          source: 'ai',
          subject: { title: 'Papierhaus Nord GmbH', amount: 2000, currency: 'USD' },
          reason: 'Rechnung eines Bürobedarfshändlers.',
        }}
      />,
    );
    expect(screen.getByText('Belegdaten')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Übernehmen/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ablehnen' })).toBeInTheDocument();
  });

  it('accept and reject call their handlers', async () => {
    const user = userEvent.setup();
    const onAccept = vi.fn();
    const onReject = vi.fn();
    render(<SuggestionCard suggestion={MATCH} onAccept={onAccept} onReject={onReject} />);
    await user.click(screen.getByRole('button', { name: /Zuordnen/ }));
    await user.click(screen.getByRole('button', { name: 'Ablehnen' }));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onReject).toHaveBeenCalledTimes(1);
  });

  it('accepting: the main button is busy, reject is disabled', () => {
    render(<SuggestionCard suggestion={MATCH} state="accepting" />);
    expect(screen.getByRole('button', { name: 'Ablehnen' })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Zuordnen/ })).toHaveAttribute('aria-busy', 'true');
  });

  it('accepted: badge shows the result, reason and actions are gone, a sentence and undo remain', async () => {
    const user = userEvent.setup();
    const onUndo = vi.fn();
    render(
      <SuggestionCard
        suggestion={MATCH}
        state="accepted"
        doneText="RE-2044 ist bezahlt."
        onUndo={onUndo}
      />,
    );
    expect(screen.getByText('Zugeordnet')).toBeInTheDocument();
    expect(screen.queryByText(/Begründung/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Ablehnen' })).toBeNull();
    expect(screen.getByText('RE-2044 ist bezahlt.')).toHaveClass('text-status-positive', {
      exact: false,
    });
    await user.click(screen.getByRole('button', { name: /Rückgängig/ }));
    expect(onUndo).toHaveBeenCalled();
  });

  it('compact: one row with a named reject icon; the chosen row is primary', () => {
    const { rerender } = render(<SuggestionCard suggestion={MATCH} variant="compact" />);
    expect(screen.getByRole('button', { name: 'Ablehnen' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Zuordnen' })).toHaveClass('bg-accent');
    rerender(<SuggestionCard suggestion={MATCH} variant="compact" active={false} />);
    expect(screen.getByRole('button', { name: 'Zuordnen' })).not.toHaveClass('bg-accent');
    expect(screen.queryByText(/Begründung/)).toBeNull();
  });

  it('passes ref, className and attributes', () => {
    const ref = createRef<HTMLDivElement>();
    render(<SuggestionCard ref={ref} suggestion={MATCH} className="mt-2" data-testid="s" />);
    expect(ref.current).toBe(screen.getByTestId('s'));
    expect(ref.current).toHaveClass('mt-2');
  });
});
