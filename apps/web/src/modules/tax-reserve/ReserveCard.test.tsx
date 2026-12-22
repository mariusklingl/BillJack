// The card "Rücklage" with a scripted server (answers in the shape of `taxReserveOverviewSchema`,
// figures invented). Switched off, loading or failed it renders nothing at all.
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { ReserveCard } from './ReserveCard.tsx';
import { failure, OFF, renderWithReserve, reserve } from './tax-reserve-test-kit.tsx';

const page = (
  <main>
    <h1>Übersicht</h1>
    <ReserveCard />
  </main>
);

const overviewCalls = (calls: { url: string }[]) =>
  calls.filter((call) => new URL(call.url).pathname === '/api/v1/tax-reserve');

describe('ReserveCard', () => {
  it('switched off: renders nothing and shows no loading state', async () => {
    const { calls } = renderWithReserve(page, { overview: OFF });
    await screen.findByRole('heading', { name: 'Übersicht' });
    expect(screen.queryByLabelText(/lädt|geladen/i)).not.toBeInTheDocument();
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
    await waitFor(() => {
      expect(overviewCalls(calls)).toHaveLength(1);
    });
    expect(screen.getByRole('main').textContent).toBe('Übersicht');
  });

  it('R-RES-01: shows target, paid and open by the user’s own rate, with the note', async () => {
    renderWithReserve(page, {
      overview: reserve({ paidCents: 350_000, openCents: 812_964 }),
    });
    const card = await screen.findByRole('region', { name: 'Rücklage' });
    expect(within(card).getByText('nach deinem Satz von 30 % · 2027')).toBeInTheDocument();
    expect(within(card).getByText('Rücklage nach deinem Satz')).toBeInTheDocument();
    expect(within(card).getByText('11.629,64 €')).toBeInTheDocument();
    expect(within(card).getByText('30 % von 38.765,45 € Gewinn laut EÜR')).toBeInTheDocument();
    expect(within(card).getByText('Bereits gezahlt')).toBeInTheDocument();
    expect(within(card).getByText('3.500,00 €')).toBeInTheDocument();
    expect(within(card).getByText('Offen')).toBeInTheDocument();
    expect(within(card).getByText('8.129,64 €')).toBeInTheDocument();
    expect(
      within(card).getByText('Keine Steuerberatung – der Satz kommt von dir.'),
    ).toBeInTheDocument();
    expect(card.textContent).not.toMatch(/deine Steuer/);
  });

  it('shows the bank balance with the day of the import and § 13b for information', async () => {
    renderWithReserve(page, { overview: reserve() });
    const card = await screen.findByRole('region', { name: 'Rücklage' });
    expect(within(card).getByText('Kontostand laut letztem Import')).toBeInTheDocument();
    expect(within(card).getByText('Stand: Import vom 04.03.2027')).toBeInTheDocument();
    expect(within(card).getByText('1 Bankkonto')).toBeInTheDocument();
    expect(within(card).getByText('§ 13b-Steuer Q1 2027 (nachrichtlich)')).toBeInTheDocument();
    expect(
      within(card).getByText('Aus der Auswertung § 13b – nicht in der Rücklage enthalten.'),
    ).toBeInTheDocument();
  });

  it('R-FRIST-02: lists the four dates of the notice, paid or open', async () => {
    renderWithReserve(page, { overview: reserve() });
    const list = await screen.findByRole('list', {
      name: 'Vorauszahlungen 2027 laut deinem Bescheid',
    });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => row.textContent)).toEqual([
      'Q1 · fällig am 10.03.20273.000,00\u00a0€bezahlt',
      'Q2 · fällig am 10.06.20273.000,00\u00a0€offen',
      'Q3 · fällig am 10.09.20273.000,00\u00a0€offen',
      'Q4 · fällig am 10.12.20273.000,00\u00a0€offen',
    ]);
  });

  it('without a notice says so', async () => {
    renderWithReserve(page, { overview: reserve({ prepayments: null }) });
    expect(
      await screen.findByText(
        'Für 2027 hast du noch keinen Bescheid über Vorauszahlungen erfasst.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: /Vorauszahlungen/ })).not.toBeInTheDocument();
  });

  it('R-RES-01: names an overpayment as more than the user’s rate asks for', async () => {
    renderWithReserve(page, {
      overview: reserve({ paidCents: 1_300_000, openCents: 0, overpaidCents: 137_036 }),
    });
    expect(
      await screen.findByText('Du hast 1.370,36 € mehr gezahlt als nach deinem Satz nötig.'),
    ).toBeInTheDocument();
  });

  it('warns when the category is missing, so payments are not counted', async () => {
    renderWithReserve(page, { overview: reserve({ categoryId: null }) });
    expect(
      await screen.findByText(/Die Kategorie „Einkommensteuer \/ Vorauszahlung \(privat\)“ fehlt/),
    ).toBeInTheDocument();
  });

  it('a failing server leaves the card out', async () => {
    const { calls } = renderWithReserve(page, { overrides: { 'GET ': () => failure(500) } });
    await waitFor(() => {
      expect(overviewCalls(calls).length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole('region', { name: 'Rücklage' })).not.toBeInTheDocument();
    expect(screen.getByRole('main').textContent).toBe('Übersicht');
  });

  it('leads to the settings by keyboard', async () => {
    renderWithReserve(page, { overview: reserve() });
    const link = await screen.findByRole('link', { name: 'Satz und Bescheide' });
    link.focus();
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByRole('heading', { name: 'Seite /settings/tax' })).toBeInTheDocument();
  });
});
