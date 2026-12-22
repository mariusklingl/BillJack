import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Timeline, type TimelineItem } from './Timeline.tsx';

const TODAY = '2027-06-14';
const ITEMS: TimelineItem[] = [
  {
    id: '1',
    kind: 'payment-matched',
    title: 'Zahlung zugeordnet – bezahlt',
    detail: '39,99 € vom Geschäftskonto',
    actor: { type: 'rule', label: 'RE-Nummer im Zweck' },
    at: '2027-06-11T08:14',
  },
  {
    id: '2',
    kind: 'committed',
    title: (
      <>
        Festgeschrieben als <strong>RE-2044</strong>
      </>
    ),
    actor: { type: 'user' },
    at: '2027-06-01T09:14',
  },
  {
    id: '3',
    kind: 'created',
    title: 'Entwurf erstellt',
    actor: { type: 'system' },
    at: '2027-05-10T06:00',
  },
  {
    id: '4',
    kind: 'send-failed',
    title: 'E-Mail nicht zugestellt',
    actor: { type: 'system' },
    at: '2027-06-14T09:12',
  },
];

describe('Timeline', () => {
  it('is an ordered list named "Verlauf" with one item per event', () => {
    render(<Timeline items={ITEMS} today={TODAY} />);
    const list = screen.getByRole('list', { name: 'Verlauf' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
  });

  it('a custom label names the list', () => {
    render(<Timeline items={ITEMS} today={TODAY} aria-label="Verlauf von RE-2044" />);
    expect(screen.getByRole('list', { name: 'Verlauf von RE-2044' })).toBeInTheDocument();
  });

  it('names the actor honestly: Du, System, Regel „…“', () => {
    render(<Timeline items={ITEMS} today={TODAY} />);
    expect(screen.getByText('Regel „RE-Nummer im Zweck“')).toBeInTheDocument();
    expect(screen.getByText('Du')).toBeInTheDocument();
    expect(screen.getAllByText('System')).toHaveLength(2);
  });

  it('time: relative + absolute, a time element with the ISO value; today and 30+ days differ', () => {
    render(<Timeline items={ITEMS} today={TODAY} />);
    const times = screen.getAllByText((_, el) => el?.tagName === 'TIME');
    expect(times[0]).toHaveAttribute('datetime', '2027-06-11T08:14');
    expect(times[0]).toHaveTextContent('vor 3 Tagen · 11.06.2027, 08:14');
    expect(times[1]).toHaveTextContent('vor 13 Tagen · 01.06.2027, 09:14');
    expect(times[2]).toHaveTextContent(/^10\.05\.2027$/);
    expect(times[3]).toHaveTextContent('heute · 09:12');
  });

  it('compact: relative + short date', () => {
    render(<Timeline items={ITEMS.slice(0, 1)} today={TODAY} density="compact" />);
    expect(screen.getByText('vor 3 Tagen · 11.06.')).toBeInTheDocument();
  });

  it('icons are silent; the title carries the meaning', () => {
    const { container } = render(<Timeline items={ITEMS} today={TODAY} />);
    container.querySelectorAll('svg').forEach((svg) => {
      expect(svg).toHaveAttribute('aria-hidden', 'true');
    });
  });

  it('shows "N ältere Ereignisse · anzeigen" and calls onShow', async () => {
    const onShow = vi.fn();
    render(<Timeline items={ITEMS} today={TODAY} more={{ count: 6, onShow }} />);
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: '6 ältere Ereignisse · anzeigen' }));
    expect(onShow).toHaveBeenCalled();
  });

  it('singular for one older event', () => {
    render(<Timeline items={ITEMS} today={TODAY} more={{ count: 1, onShow: () => {} }} />);
    expect(
      screen.getByRole('button', { name: '1 älteres Ereignis · anzeigen' }),
    ).toBeInTheDocument();
  });

  it('passes ref, className and attributes', () => {
    const ref = createRef<HTMLOListElement>();
    render(<Timeline ref={ref} items={ITEMS} today={TODAY} className="mt-2" data-testid="t" />);
    expect(ref.current).toBe(screen.getByTestId('t'));
    expect(ref.current).toHaveClass('mt-2');
  });
});
